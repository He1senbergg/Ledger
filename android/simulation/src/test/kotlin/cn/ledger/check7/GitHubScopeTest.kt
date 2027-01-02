package cn.ledger.check7

import java.io.IOException
import org.junit.Assert.*
import org.junit.Test

class GitHubScopeTest {
    @Test
    fun atlasOnlyWritesItsOwnVisitFile() {
        val scope = GitHubScope("example", "atlas")
        val base = "https://api.github.com/repos/example/AnnualReview-Data"
        val visits = "/contents/atlas/visits.json"
        for (path in listOf("", "/contents/README.md", "/contents/narratives",
                "/contents/reports/2025.json", "/contents/narratives/2026.json", visits)) {
            assertTrue(scope.allows("GET", base + path))
            assertEquals(path == visits, scope.allows("PUT", base + path))
            assertFalse(scope.allows("DELETE", base + path))
        }
        for (path in listOf("/contents/state", "/contents/atlas/%2e%2e/visits.json",
                "/contents/atlas/visits.json?ref=dev", "/dispatches")) {
            for (method in listOf("GET", "PUT", "POST")) assertFalse(scope.allows(method, base + path))
        }
        assertFalse(scope.allows("PUT", base.replace("example", "other") + visits))
        assertFalse(scope.commit("POST", "https://api.github.com/graphql", "example/AnnualReview-Data"))
    }

    @Test
    fun atlasMusicOnlyReadsThreeFixedFiles() {
        val scope = GitHubScope("example", "atlas")
        val root = "https://api.github.com/repos/example/AnnualReview-Data/contents/atlas/music/"
        for (name in listOf("aac-1.txt", "aac-2.txt", "aac-3.txt")) {
            assertTrue(scope.allows("GET", root + name))
            for (method in listOf("PUT", "POST", "PATCH", "DELETE")) {
                assertFalse(scope.allows(method, root + name))
            }
        }
        for (name in listOf("", "aac-0.txt", "aac-4.txt", "aac-01.txt", "AAC-1.txt",
                "aac-1.txt?", "aac-2.txt?ref=dev", "aac-3.txt#part", "aac-1.txt/",
                "aac-1.txt.bak", "%61ac-1.txt", "../music/aac-1.txt")) {
            assertFalse(name, scope.allows("GET", root + name))
        }
        assertFalse(scope.allows("GET", root.replace("example", "other") + "aac-1.txt"))
    }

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
