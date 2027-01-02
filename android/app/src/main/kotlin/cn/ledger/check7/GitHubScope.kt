package cn.ledger.check7

import java.net.URI
import java.util.Locale

class GitHubScope {
    private val site: String
    private val repo: String

    constructor(owner: String, site: String) {
        this.site = site
        var suffix: String
        when (site) {
            "finance" -> {
                suffix = "financeledger-data"
            }
            "life" -> {
                suffix = "lifeledger"
            }
            "time" -> {
                suffix = "timeledger-data"
            }
            "learn" -> {
                suffix = "learnledger-data"
            }
            "atlas" -> suffix = "annualreview-data"
            "weekly" -> {
                suffix = "weeklyledger-data"
            }
            else -> {
                throw IllegalArgumentException()
            }
        }
        repo = owner + "/" + suffix
    }

    fun allows(method: String, url: String): Boolean {
        val uri: URI = URI.create(url)
        if (!"https".equals(uri.getScheme()) || !"api.github.com".equals(uri.getRawAuthority()) || uri.getFragment() != null) return false
        val path: String = uri.getRawPath().lowercase(Locale.ROOT)
        val root: String = "/repos/" + repo
        if (!path.equals(root) && !path.startsWith(root + "/")) return false
        if (path.contains("%2e") || path.contains("%2f") || path.contains("%5c") || path.contains("%25") || path.contains("//") || !uri.normalize().getRawPath().equals(uri.getRawPath())) return false
        val route: String = path.substring(root.length)
        if (site == "atlas") return allowsAtlas(method, uri.rawPath.substring(root.length), uri.rawQuery)
        if ("GET".equals(method)) return true
        if ("PUT".equals(method)) return ("finance".equals(site) || "learn".equals(site) || "time".equals(site)) && route.startsWith("/contents/")
        return "POST".equals(method) && "finance".equals(site) && route.equals("/dispatches")
    }

    private fun allowsAtlas(method: String, rawRoute: String, query: String?): Boolean {
        if (query != null) return false
        val route = rawRoute.lowercase(Locale.ROOT)
        if (route == "/contents/atlas/visits.json") return method == "GET" || method == "PUT"
        if (method != "GET") return false
        return route.isEmpty() || route == "/contents/readme.md" ||
            rawRoute.matches(Regex("/contents/atlas/music/aac-[123][.]txt")) ||
            route.matches(Regex("/contents/(reports|narratives)(/[0-9]{4}[.]json)?"))
    }

    fun commit(method: String, url: String, name: String): Boolean {
        return "finance".equals(site) && "POST".equals(method) && "https://api.github.com/graphql".equals(url) && repo.equals(name, ignoreCase = true)
    }
}
