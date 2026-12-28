package cn.ledger.check7

import java.io.IOException
import org.junit.Assert.*
import org.junit.Test

class GitHubScopeTest {
    @Test
    fun onlyExactIndexCanUseSharedCredential() {
        val index = "https://api.github.com/repos/example/Ledger/git/trees/main?recursive=1"
        val trail = mutableListOf<String>()
        val plain =
            WebAssets.Http { _, _ ->
                trail += "anonymous"
                ByteArray(0)
            }
        val auth =
            WebAssets.Http { _, _ ->
                trail += "authorized"
                ByteArray(1)
            }
        assertEquals(1, WebAssets.fetchIndex("example", index, 1, auth, plain).size)
        for (url in
            listOf(
                index + "x",
                index.replace("example", "elsewhere"),
                "https://raw.githubusercontent.com/x",
                "https://codeload.github.com/x",
            )) {
            assertEquals(0, WebAssets.fetchIndex("example", url, 1, auth, plain).size)
        }
        assertEquals(
            listOf("authorized", "anonymous", "anonymous", "anonymous", "anonymous"),
            trail,
        )
        for (code in listOf(401, 403, 429, 503)) {
            trail.clear()
            WebAssets.fetchIndex(
                "example",
                index,
                1,
                { _, _ ->
                    trail += "authorized"
                    throw IOException("status $code")
                },
                plain,
            )
            assertEquals(listOf("authorized", "anonymous"), trail)
        }
    }

    @Test
    fun requestsStayWithinTheSelectedRepositoryAndMethod() {
        val repos =
            mapOf(
                "finance" to "FinanceLedger-Data",
                "learn" to "LearnLedger-Data",
                "life" to "LifeLedger",
                "time" to "TimeLedger-Data",
                "weekly" to "WeeklyLedger-data",
            )
        for ((site, name) in repos) {
            val scope = GitHubScope("example", site)
            val repo = "https://api.github.com/repos/example/$name"
            val finance = site == "finance"
            assertTrue(scope.allows("GET", repo))
            assertTrue(scope.allows("GET", "$repo/contents/test?ref=main"))
            assertEquals(
                site in setOf("finance", "time", "learn"),
                scope.allows("PUT", "$repo/contents/test"),
            )
            assertEquals(finance, scope.allows("POST", "$repo/dispatches"))
            assertFalse(scope.allows("POST", "$repo/actions/workflows/price.yml/dispatches"))
            assertFalse(scope.allows("POST", "$repo/hooks"))
            assertFalse(scope.allows("DELETE", "$repo/contents/1"))
            assertFalse(scope.allows("GET", "$repo-other"))
            assertFalse(scope.allows("GET", repo.replace("example", "other")))
            assertFalse(scope.allows("GET", repo.replace(".com", ".com.evil.test")))
            assertFalse(scope.allows("GET", repo.replace(".com", ".com@evil.test")))
            assertFalse(scope.allows("GET", "$repo/../other"))
            assertFalse(scope.allows("GET", "$repo/%2E%2e/other"))
            assertFalse(scope.commit("POST", "https://api.github.com/graphql", "example/Other"))
            assertEquals(
                finance,
                scope.commit("POST", "https://api.github.com/graphql", "example/FinanceLedger-Data"),
            )
        }
    }
}
