package cn.ledger.check7

import android.net.Uri
import android.webkit.WebMessage
import android.webkit.WebMessagePort
import android.webkit.WebView
import java.io.*
import java.net.*
import java.nio.charset.StandardCharsets
import java.util.*
import java.util.concurrent.*
import org.json.JSONObject

/** One origin-bound channel per document. No JavascriptInterface and no API to return a token. */
class GitHubPort {
    private val main = android.os.Handler(android.os.Looper.getMainLooper())
    private val calls = HashMap<Int, Call>()
    private var port: WebMessagePort? = null

    fun close() {
        port?.close()
        port = null
        for (c in calls.values) c.cancel()
        calls.clear()
    }

    fun connect(page: WebView, origin: String, owner: String, site: String, access: TokenStore.Access?) {
        if (port != null || access == null || access.secret.isEmpty()) return
        val scope = GitHubScope(owner, site)
        val pair: Array<WebMessagePort> = page.createWebMessageChannel()
        port = pair[0]
        pair[0].setWebMessageCallback(object : WebMessagePort.WebMessageCallback() {
            override fun onMessage(sender: WebMessagePort, msg: WebMessage) {
                if (pair[0] !== port) return
                try {
                    val data = JSONObject(msg.getData())
                    val id: Int = data.getInt("id")
                    if (data.optBoolean("cancel")) {
                        val c: Call? = calls.remove(id)
                        if (c != null) c.cancel()
                        return
                    }
                    if (calls.containsKey(id)) return
                    if (calls.size >= 24) {
                        sender.postMessage(WebMessage("{\"id\":" + id + "}"))
                        return
                    }
                    val call = Call()
                    calls.put(id, call)
                    IO.execute({
                        val response = JSONObject()
                        try {
                            response.put("id", id)
                            call.request(scope, access.secret, data, response)
                        } catch (ignored: Exception) {}
                        val json: String = response.toString()
                        // A background clock WebView is never attached to a window.
                        main.post({
                            if (port === pair[0] && calls.get(id) === call) {
                                calls.remove(id)
                                sender.postMessage(WebMessage(json))
                            }
                        })
                    })
                } catch (ignored: Exception) {}
            }
        })
        page.postWebMessage(WebMessage("ledger-github:" + access.id, arrayOf(pair[1])), Uri.parse(origin))
    }

    private class Call {
        @Volatile
        private var cancelled: Boolean = false

        @Volatile
        private var connection: HttpURLConnection? = null

        fun cancel() {
            cancelled = true
            val current: HttpURLConnection? = connection
            if (current != null) CANCEL.execute(current::disconnect)
        }

        private fun send(c: HttpURLConnection, bytes: ByteArray) {
            c.getOutputStream().use { out ->
                out.write(bytes)
            }
        }

        private fun receive(c: HttpURLConnection, status: Int, response: JSONObject) {
            (if (status >= 400) c.getErrorStream() else c.getInputStream()).use { input ->
                if (input != null) response.put("text", String(WebAssets.read(input, 32000000), StandardCharsets.UTF_8))
            }
        }

        fun request(scope: GitHubScope, token: String, data: JSONObject, response: JSONObject) {
            val url: String = data.getString("url")
            val method: String = data.getString("method")
            var body: String = data.optString("body", "")
            if (!scope.allows(method, url)) {
                if (!"https://api.github.com/graphql".equals(url)) return
                val operation = JSONObject(body)
                val input: JSONObject = operation.getJSONObject("variables").getJSONObject("input")
                val branch: JSONObject = input.getJSONObject("branch")
                if (!scope.commit(method, url, branch.getString("repositoryNameWithOwner")) || !COMMIT.equals(operation.getString("query")) || !"main".equals(branch.getString("branchName"))) return
                body = JSONObject().put("query", COMMIT).put("variables", JSONObject().put("input", input)).toString()
            }
            if (cancelled || token.isEmpty()) return
            val c: HttpURLConnection = (URL(url).openConnection() as HttpURLConnection)
            connection = c
            try {
                if (cancelled) return
                c.setInstanceFollowRedirects(false)
                c.setUseCaches(false)
                c.setConnectTimeout(10000)
                c.setReadTimeout(30000)
                c.setRequestMethod(method)
                c.setRequestProperty("User-Agent", "Ledger-Android")
                c.setRequestProperty("Authorization", "Bearer " + token)
                c.setRequestProperty("Accept", (if (data.optBoolean("raw")) "application/vnd.github.raw+json" else "application/vnd.github+json"))
                val version: String = data.optString("version")
                if (version.matches(Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}"))) c.setRequestProperty("X-GitHub-Api-Version", version)
                if (!"GET".equals(method)) {
                    val bytes: ByteArray = body.toByteArray(StandardCharsets.UTF_8)
                    c.setRequestProperty("Content-Type", "application/json")
                    c.setDoOutput(true)
                    c.setFixedLengthStreamingMode(bytes.size)
                    if (cancelled) return
                    send(c, bytes)
                }
                val status: Int = c.getResponseCode()
                if (status < 200 || status >= 300 && status < 400) return
                receive(c, status, response)
                response.put("remaining", c.getHeaderField("X-RateLimit-Remaining"))
                response.put("status", status)
            } finally {
                connection = null
                c.disconnect()
            }
        }
    }

    companion object {
        private val IO: ExecutorService = Executors.newFixedThreadPool(4)
        private val CANCEL: ExecutorService = Executors.newSingleThreadExecutor()
        private const val COMMIT: String = "mutation(\$input:CreateCommitOnBranchInput!){createCommitOnBranch(input:\$input){commit{oid}}}"
    }
}
