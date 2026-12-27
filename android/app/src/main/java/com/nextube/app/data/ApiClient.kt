package com.nextube.app.data

import com.nextube.app.BuildConfig
import java.net.HttpURLConnection
import java.net.URL

object ApiClient {
  private val baseUrl = BuildConfig.API_BASE_URL

  fun fetchHealth(): String = get("/health")
  fun fetchFeed(feed: String = "home"): String = get("/videos?feed=$feed")

  private fun get(path: String): String {
    val conn = (URL("$baseUrl$path").openConnection() as HttpURLConnection).apply {
      requestMethod = "GET"
      connectTimeout = 8000
      readTimeout = 8000
    }
    return conn.inputStream.bufferedReader().use { it.readText() }
  }
}
