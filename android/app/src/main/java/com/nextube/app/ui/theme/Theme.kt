package com.nextube.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val NextubeRed = Color(0xFFE50914)
val NextubeBlack = Color(0xFF09090B)
val NextubeSurface = Color(0xFF18181D)

private val DarkPalette = darkColorScheme(primary = NextubeRed, background = NextubeBlack, surface = NextubeSurface, onPrimary = Color.White, onBackground = Color.White)
private val LightPalette = lightColorScheme(primary = NextubeRed, background = Color(0xFFF8F8FA), surface = Color.White, onPrimary = Color.White, onBackground = NextubeBlack)

@Composable
fun NextubeTheme(darkTheme: Boolean = true, content: @Composable () -> Unit) {
  MaterialTheme(colorScheme = if (darkTheme) DarkPalette else LightPalette, content = content)
}
