package com.nextube.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.nextube.app.data.ApiClient
import com.nextube.app.ui.theme.NextubeTheme
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class MainActivity : ComponentActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setContent {
      var dark by remember { mutableStateOf(true) }
      var statusText by remember { mutableStateOf("Connecting to NEXTUBE API...") }
      var tab by remember { mutableIntStateOf(0) }
      val tabs = listOf("Home", "Shorts", "Studio", "Monetize")

      LaunchedEffect(Unit) {
        statusText = withContext(Dispatchers.IO) {
          runCatching { ApiClient.fetchHealth() }.getOrElse { "Offline / API unreachable: ${it.message}" }
        }
      }

      NextubeTheme(darkTheme = dark) {
        Scaffold(
          topBar = {
            Row(Modifier.fillMaxWidth().padding(16.dp), horizontalArrangement = Arrangement.SpaceBetween) {
              Text("NEXTUBE", style = MaterialTheme.typography.headlineSmall)
              TextButton(onClick = { dark = !dark }) { Text(if (dark) "Light" else "Dark") }
            }
          },
          bottomBar = {
            NavigationBar {
              tabs.forEachIndexed { idx, label ->
                NavigationBarItem(selected = tab == idx, onClick = { tab = idx }, label = { Text(label) }, icon = {})
              }
            }
          },
        ) { inner ->
          Column(Modifier.padding(inner).padding(16.dp)) {
            Text("Your Videos. Your World.", style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(8.dp))
            Text("Developed by Puneet. • Tab: ${tabs[tab]}")
            Spacer(Modifier.height(12.dp))
            Text(statusText, style = MaterialTheme.typography.bodySmall)
          }
        }
      }
    }
  }
}
