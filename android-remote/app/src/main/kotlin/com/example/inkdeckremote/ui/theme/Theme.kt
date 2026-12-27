package com.example.inkdeckremote.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val RemoteChassis = Color(0xFF0E0E11)
val RemoteSurface = Color(0xFF19191E)
val RemoteKeyBg = Color(0xFF23232A)
val RemoteBorder = Color(0xFF34343D)
val PaperWhite = Color(0xFFF4F3EE)
val MutedText = Color(0xFF9C9BA5)
val LedGreen = Color(0xFF22C55E)
val LedAmber = Color(0xFFF59E0B)
val LedRed = Color(0xFFEF4444)
val KeyRed = Color(0xFFB91C1C)
val KeyGreen = Color(0xFF15803D)
val KeyYellow = Color(0xFFB45309)
val KeyBlue = Color(0xFF1D4ED8)

private val DarkRemoteColors = darkColorScheme(
  primary = PaperWhite,
  onPrimary = RemoteChassis,
  background = RemoteChassis,
  onBackground = PaperWhite,
  surface = RemoteSurface,
  onSurface = PaperWhite,
  surfaceVariant = RemoteKeyBg,
  onSurfaceVariant = MutedText,
  outline = RemoteBorder,
  error = LedRed,
)

@Composable
fun InkDeckRemoteTheme(content: @Composable () -> Unit) {
  MaterialTheme(
    colorScheme = DarkRemoteColors,
    content = content,
  )
}
