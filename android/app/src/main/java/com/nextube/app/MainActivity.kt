package com.nextube.app

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.nextube.app.ui.theme.NextubeTheme

class MainActivity : ComponentActivity() {
  private var webView: WebView? = null
  private var filePathCallback: ValueCallback<Array<Uri>>? = null

  private val homeUrl = "https://creovoai-puneet.github.io/nextube/"

  private val filePickerLauncher =
    registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
      val callback = filePathCallback ?: return@registerForActivityResult
      val uris = if (result.resultCode == RESULT_OK) {
        val data = result.data
        when {
          data?.clipData != null -> {
            val count = data.clipData!!.itemCount
            Array(count) { i -> data.clipData!!.getItemAt(i).uri }
          }
          data?.data != null -> arrayOf(data.data!!)
          else -> null
        }
      } else {
        null
      }
      callback.onReceiveValue(uris)
      filePathCallback = null
    }

  @SuppressLint("SetJavaScriptEnabled")
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)

    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        val wv = webView
        if (wv != null && wv.canGoBack()) {
          wv.goBack()
        } else {
          isEnabled = false
          onBackPressedDispatcher.onBackPressed()
        }
      }
    })

    setContent {
      var isLoading by remember { mutableStateOf(true) }
      var hasError by remember { mutableStateOf(false) }

      NextubeTheme(darkTheme = true) {
        Box(
          modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFF0F0F10))
            .systemBarsPadding(),
        ) {
          AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { ctx ->
              WebView(ctx).apply {
                setBackgroundColor(android.graphics.Color.parseColor("#0F0F10"))
                settings.apply {
                  javaScriptEnabled = true
                  domStorageEnabled = true
                  databaseEnabled = true
                  mediaPlaybackRequiresUserGesture = false
                  loadWithOverviewMode = true
                  useWideViewPort = true
                  allowFileAccess = false
                  allowContentAccess = true
                  mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                  userAgentString = "$userAgentString NEXTUBE-Android/1.0.2"
                }

                webViewClient = object : WebViewClient() {
                  override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val uri = request?.url ?: return false
                    val scheme = uri.scheme?.lowercase() ?: return false
                    val host = uri.host?.lowercase() ?: ""

                    val isOwnApp = (scheme == "https" || scheme == "http") &&
                      (host == "creovoai-puneet.github.io" || host == "nextube-api.onrender.com" || host == "checkout.razorpay.com" || host == "api.razorpay.com")

                    if (isOwnApp) return false

                    return try {
                      startActivity(Intent(Intent.ACTION_VIEW, uri))
                      true
                    } catch (_: ActivityNotFoundException) {
                      true
                    }
                  }

                  override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                    hasError = false
                    isLoading = true
                  }

                  override fun onPageFinished(view: WebView?, url: String?) {
                    isLoading = false
                  }

                  override fun onReceivedError(
                    view: WebView?,
                    request: WebResourceRequest?,
                    error: WebResourceError?,
                  ) {
                    if (request?.isForMainFrame == true) {
                      isLoading = false
                      hasError = true
                    }
                  }
                }

                webChromeClient = object : WebChromeClient() {
                  override fun onShowFileChooser(
                    webView: WebView?,
                    filePathCallback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?,
                  ): Boolean {
                    this@MainActivity.filePathCallback?.onReceiveValue(null)
                    this@MainActivity.filePathCallback = filePathCallback
                    return try {
                      val intent = fileChooserParams?.createIntent()
                        ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                          addCategory(Intent.CATEGORY_OPENABLE)
                          type = "*/*"
                        }
                      filePickerLauncher.launch(intent)
                      true
                    } catch (_: Exception) {
                      this@MainActivity.filePathCallback = null
                      false
                    }
                  }
                }

                loadUrl(homeUrl)
                webView = this
              }
            },
          )

          if (isLoading && !hasError) {
            LinearProgressIndicator(
              modifier = Modifier
                .fillMaxWidth()
                .align(Alignment.TopCenter),
              color = Color(0xFFE50914),
            )
          }

          if (hasError) {
            Column(
              modifier = Modifier
                .fillMaxSize()
                .background(Color(0xFF0F0F10))
                .padding(24.dp),
              verticalArrangement = Arrangement.Center,
              horizontalAlignment = Alignment.CenterHorizontally,
            ) {
              Text("NEXTUBE", style = MaterialTheme.typography.headlineMedium, color = Color.White)
              Spacer(Modifier.height(8.dp))
              Text(
                "Unable to connect. Please check your internet connection and try again.",
                color = Color(0xFFA1A1AA),
              )
              Spacer(Modifier.height(16.dp))
              Button(
                onClick = {
                  hasError = false
                  isLoading = true
                  webView?.loadUrl(homeUrl)
                },
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFE50914)),
              ) {
                Text("Retry", color = Color.White)
              }
            }
          }
        }
      }
    }
  }

  override fun onDestroy() {
    filePathCallback?.onReceiveValue(null)
    filePathCallback = null
    webView?.destroy()
    webView = null
    super.onDestroy()
  }
}
