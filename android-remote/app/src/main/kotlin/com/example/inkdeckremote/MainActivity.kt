package com.example.inkdeckremote

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.os.Bundle
import android.view.HapticFeedbackConstants
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.example.inkdeckremote.data.*
import com.example.inkdeckremote.ui.theme.*
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    enableEdgeToEdge()
    setContent {
      InkDeckRemoteTheme {
        Surface(modifier = Modifier.fillMaxSize(), color = RemoteChassis) {
          InkDeckRemoteApp()
        }
      }
    }
  }
}

private enum class RemoteTab(val label: String, val glyph: String) {
  REMOTE("Remote", "◎"),
  CHANNELS("Channels", "▤"),
  HUB("Server Hub", "⊞"),
}

@Composable
private fun InkDeckRemoteApp() {
  val ctx = LocalContext.current
  val view = LocalView.current
  val prefs = remember { ctx.getSharedPreferences("inkdeck_remote_prefs", Context.MODE_PRIVATE) }
  val scope = rememberCoroutineScope()

  var serverUrl by remember {
    mutableStateOf(prefs.getString("server_url", RemoteClient.DEFAULT_SERVER_URL) ?: RemoteClient.DEFAULT_SERVER_URL)
  }
  var manifest by remember { mutableStateOf<RemoteManifest?>(null) }
  var previewBitmap by remember { mutableStateOf<Bitmap?>(null) }
  var lastPreviewUrl by remember { mutableStateOf<String?>(null) }
  var isOnline by remember { mutableStateOf(false) }
  var isBusy by remember { mutableStateOf(false) }
  var statusToast by remember { mutableStateOf<String?>(null) }
  var activeTab by remember { mutableStateOf(RemoteTab.REMOTE) }

  var showServerDialog by remember { mutableStateOf(false) }
  var showProfilesDialog by remember { mutableStateOf(false) }
  var pinTarget by remember { mutableStateOf<RemoteProfile?>(null) }
  var webLink by remember { mutableStateOf<RemoteQuickLink?>(null) }

  fun haptic() {
    view.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)
  }

  fun notify(msg: String) {
    statusToast = msg
  }

  suspend fun refresh(forcePreview: Boolean = false) {
    val res = RemoteClient.fetchManifest(serverUrl)
    res.onSuccess { m ->
      manifest = m
      isOnline = true
      val pUrl = m.nowPlaying.previewUrl
      if (forcePreview || pUrl != lastPreviewUrl || previewBitmap == null) {
        lastPreviewUrl = pUrl
        previewBitmap = RemoteClient.fetchPreviewBitmap(serverUrl, pUrl)
      }
    }.onFailure { err ->
      isOnline = false
      if (manifest == null) notify("Cannot reach server: ${err.message ?: "offline"}")
    }
  }

  fun runRemoteCall(label: String, call: suspend () -> Result<*>) {
    haptic()
    scope.launch {
      isBusy = true
      call().onSuccess {
        notify(label)
        delay(220)
        refresh(forcePreview = true)
      }.onFailure { err ->
        notify("Error: ${err.message ?: "failed"}")
      }
      isBusy = false
    }
  }

  // Live Wi-Fi auto-sync every 8 seconds so new plugins/playlists/actions appear automatically!
  LaunchedEffect(serverUrl) {
    while (true) {
      refresh(forcePreview = false)
      delay(8000)
    }
  }

  // Auto-hide toast after 2.6 seconds
  LaunchedEffect(statusToast) {
    if (statusToast != null) {
      delay(2600)
      statusToast = null
    }
  }

  Scaffold(
    containerColor = RemoteChassis,
    bottomBar = {
      NavigationBar(containerColor = RemoteSurface, tonalElevation = 0.dp) {
        RemoteTab.entries.forEach { tab ->
          val selected = activeTab == tab
          NavigationBarItem(
            selected = selected,
            onClick = { haptic(); activeTab = tab },
            icon = { Text(tab.glyph, fontSize = 18.sp, fontWeight = FontWeight.Bold) },
            label = { Text(tab.label, fontSize = 11.sp, fontWeight = FontWeight.SemiBold) },
            colors = NavigationBarItemDefaults.colors(
              selectedIconColor = RemoteChassis,
              selectedTextColor = PaperWhite,
              indicatorColor = PaperWhite,
              unselectedIconColor = MutedText,
              unselectedTextColor = MutedText,
            ),
          )
        }
      }
    },
  ) { innerPadding ->
    Box(
      modifier = Modifier
        .fillMaxSize()
        .padding(innerPadding)
        .background(RemoteChassis),
    ) {
      Column(modifier = Modifier.fillMaxSize()) {
        // Persistent Hardware Remote Status Bezel
        RemoteTopBezel(
          serverUrl = serverUrl,
          isOnline = isOnline,
          isBusy = isBusy,
          manifest = manifest,
          onTapServer = { haptic(); showServerDialog = true },
          onTapProfile = { haptic(); showProfilesDialog = true },
        )

        when (activeTab) {
          RemoteTab.REMOTE -> RemoteControlTab(
            manifest = manifest,
            previewBitmap = previewBitmap,
            isBusy = isBusy,
            onPrevPlugin = { runRemoteCall("Previous plugin") { RemoteClient.stepPlaylist(serverUrl, -1) } },
            onNextPlugin = { runRemoteCall("Next plugin") { RemoteClient.stepPlaylist(serverUrl, 1) } },
            onCyclePlaylist = { delta ->
              val pls = manifest?.playlists ?: emptyList()
              if (pls.isNotEmpty()) {
                val idx = pls.indexOfFirst { it.isActive }.coerceAtLeast(0)
                val target = pls[(idx + delta + pls.size) % pls.size]
                runRemoteCall("Playlist: ${target.name}") { RemoteClient.selectPlaylist(serverUrl, target.id) }
              }
            },
            onSelectPlaylist = { pl ->
              runRemoteCall("Playlist: ${pl.name}") { RemoteClient.selectPlaylist(serverUrl, pl.id) }
            },
            onOkPeek = {
              val id = manifest?.nowPlaying?.pluginId
              val name = manifest?.nowPlaying?.pluginName ?: "plugin"
              if (id != null) runRemoteCall("1m Peek: $name") { RemoteClient.peekPlugin(serverUrl, id) }
            },
            onRunAction = { act ->
              runRemoteCall(act.label) { RemoteClient.execute(serverUrl, act.method, act.endpoint, act.bodyJson) }
            },
            onRefreshPreview = { runRemoteCall("Synced") { RemoteClient.fetchManifest(serverUrl) } },
          )

          RemoteTab.CHANNELS -> ChannelsTab(
            manifest = manifest,
            onShow = { p -> runRemoteCall("Activated: ${p.name}") { RemoteClient.activatePlugin(serverUrl, p.id) } },
            onPeek = { p -> runRemoteCall("1m Peek: ${p.name}") { RemoteClient.peekPlugin(serverUrl, p.id) } },
          )

          RemoteTab.HUB -> ServerHubTab(
            manifest = manifest,
            onOpenLink = { link -> haptic(); webLink = link },
            onRunAction = { act ->
              runRemoteCall(act.label) { RemoteClient.execute(serverUrl, act.method, act.endpoint, act.bodyJson) }
            },
          )
        }
      }

      // Floating tactile toast pill
      statusToast?.let { msg ->
        Surface(
          modifier = Modifier
            .align(Alignment.BottomCenter)
            .padding(bottom = 14.dp, start = 20.dp, end = 20.dp),
          color = PaperWhite,
          contentColor = RemoteChassis,
          shape = RoundedCornerShape(999.dp),
          shadowElevation = 6.dp,
        ) {
          Text(
            text = msg,
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 9.dp),
            fontSize = 13.sp,
            fontWeight = FontWeight.Bold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
          )
        }
      }
    }
  }

  // Server URL Settings Dialog
  if (showServerDialog) {
    var draft by remember(serverUrl) { mutableStateOf(serverUrl) }
    AlertDialog(
      onDismissRequest = { showServerDialog = false },
      containerColor = RemoteSurface,
      title = { Text("InkDeck Server (Wi-Fi)", color = PaperWhite, fontWeight = FontWeight.Bold) },
      text = {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
          Text("Enter your PC's Wi-Fi LAN address. The remote automatically syncs all plugins, playlists, profiles, and actions.", color = MutedText, fontSize = 13.sp)
          OutlinedTextField(
            value = draft,
            onValueChange = { draft = it },
            singleLine = true,
            label = { Text("Server URL") },
            placeholder = { Text("http://192.168.1.100:8787") },
          )
        }
      },
      confirmButton = {
        Button(onClick = {
          val clean = draft.trim().trimEnd('/')
          serverUrl = clean.ifBlank { RemoteClient.DEFAULT_SERVER_URL }
          prefs.edit().putString("server_url", serverUrl).apply()
          showServerDialog = false
          manifest = null
          lastPreviewUrl = null
          previewBitmap = null
          scope.launch { refresh(forcePreview = true) }
        }) { Text("Save & Connect") }
      },
      dismissButton = {
        TextButton(onClick = { showServerDialog = false }) { Text("Cancel", color = MutedText) }
      },
    )
  }

  // Profile Switcher Dialog
  if (showProfilesDialog) {
    val profiles = manifest?.profiles ?: emptyList()
    AlertDialog(
      onDismissRequest = { showProfilesDialog = false },
      containerColor = RemoteSurface,
      title = { Text("Who's using InkDeck?", color = PaperWhite, fontWeight = FontWeight.Bold) },
      text = {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
          profiles.forEach { p ->
            Surface(
              modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(12.dp))
                .clickable {
                  haptic()
                  if (p.hasPin && !p.isActive) {
                    showProfilesDialog = false
                    pinTarget = p
                  } else {
                    showProfilesDialog = false
                    runRemoteCall("Profile: ${p.name}") { RemoteClient.switchProfile(serverUrl, p.id) }
                  }
                },
              color = if (p.isActive) RemoteKeyBg else RemoteChassis,
              border = BorderStroke(1.dp, if (p.isActive) PaperWhite else RemoteBorder),
              shape = RoundedCornerShape(12.dp),
            ) {
              Row(
                modifier = Modifier.padding(12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
              ) {
                Text(p.avatar, fontSize = 24.sp)
                Column(modifier = Modifier.weight(1f)) {
                  Text(p.name, color = PaperWhite, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                  Text("${p.pluginsCount} plugins${if (p.hasPin) " · PIN" else ""}", color = MutedText, fontSize = 12.sp)
                }
                if (p.isActive) {
                  Box(modifier = Modifier.size(10.dp).clip(CircleShape).background(LedGreen))
                }
              }
            }
          }
        }
      },
      confirmButton = {
        TextButton(onClick = { showProfilesDialog = false }) { Text("Close", color = PaperWhite) }
      },
    )
  }

  // PIN Unlock Dialog
  pinTarget?.let { target ->
    var pinInput by remember(target.id) { mutableStateOf("") }
    AlertDialog(
      onDismissRequest = { pinTarget = null },
      containerColor = RemoteSurface,
      title = { Text("${target.avatar} Unlock ${target.name}", color = PaperWhite, fontWeight = FontWeight.Bold) },
      text = {
        OutlinedTextField(
          value = pinInput,
          onValueChange = { if (it.length <= 4 && it.all(Char::isDigit)) pinInput = it },
          singleLine = true,
          label = { Text("4-digit PIN") },
          visualTransformation = PasswordVisualTransformation(),
          keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
        )
      },
      confirmButton = {
        Button(
          enabled = pinInput.length == 4,
          onClick = {
            val entered = pinInput
            pinTarget = null
            runRemoteCall("Profile: ${target.name}") { RemoteClient.switchProfile(serverUrl, target.id, entered) }
          },
        ) { Text("Unlock") }
      },
      dismissButton = {
        TextButton(onClick = { pinTarget = null }) { Text("Cancel", color = MutedText) }
      },
    )
  }

  // Embedded Companion WebView Modal (renders ANY current or future server page!)
  webLink?.let { link ->
    Dialog(
      onDismissRequest = { webLink = null },
      properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
      val fullUrl = "${serverUrl.trimEnd('/')}${link.path}"
      Column(modifier = Modifier.fillMaxSize().background(RemoteChassis)) {
        Row(
          modifier = Modifier
            .fillMaxWidth()
            .background(RemoteSurface)
            .statusBarsPadding()
            .padding(horizontal = 12.dp, vertical = 10.dp),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.SpaceBetween,
        ) {
          Text("${link.icon}  ${link.title}", color = PaperWhite, fontWeight = FontWeight.Bold, fontSize = 16.sp)
          TextButton(onClick = { webLink = null; scope.launch { refresh(true) } }) {
            Text("✕ Close", color = PaperWhite, fontWeight = FontWeight.Bold)
          }
        }
        InkDeckWebView(url = fullUrl, modifier = Modifier.weight(1f).fillMaxWidth())
      }
    }
  }
}

@Composable
private fun RemoteTopBezel(
  serverUrl: String,
  isOnline: Boolean,
  isBusy: Boolean,
  manifest: RemoteManifest?,
  onTapServer: () -> Unit,
  onTapProfile: () -> Unit,
) {
  val ledColor = when {
    isBusy -> LedAmber
    isOnline -> LedGreen
    else -> LedRed
  }
  Row(
    modifier = Modifier
      .fillMaxWidth()
      .background(RemoteSurface)
      .border(0.5.dp, RemoteBorder)
      .padding(horizontal = 14.dp, vertical = 10.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.SpaceBetween,
  ) {
    Row(
      modifier = Modifier
        .clip(RoundedCornerShape(999.dp))
        .clickable(onClick = onTapServer)
        .padding(end = 6.dp),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
      Box(
        modifier = Modifier
          .size(10.dp)
          .shadow(if (isOnline) 6.dp else 0.dp, CircleShape)
          .clip(CircleShape)
          .background(ledColor),
      )
      Column {
        Text(
          text = manifest?.serverName ?: "InkDeck Remote",
          color = PaperWhite,
          fontSize = 13.sp,
          fontWeight = FontWeight.ExtraBold,
        )
        Text(
          text = serverUrl.removePrefix("http://").removePrefix("https://"),
          color = MutedText,
          fontSize = 10.sp,
          fontFamily = FontFamily.Monospace,
        )
      }
    }

    Row(
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
      manifest?.device?.batteryPct?.let { batt ->
        Surface(
          color = RemoteKeyBg,
          shape = RoundedCornerShape(999.dp),
          border = BorderStroke(1.dp, RemoteBorder),
        ) {
          Text(
            text = "🔋 $batt%",
            modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp),
            color = if (batt <= 20) LedRed else PaperWhite,
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold,
          )
        }
      }

      val prof = manifest?.activeProfile
      Surface(
        modifier = Modifier.clip(RoundedCornerShape(999.dp)).clickable(onClick = onTapProfile),
        color = RemoteKeyBg,
        shape = RoundedCornerShape(999.dp),
        border = BorderStroke(1.dp, RemoteBorder),
      ) {
        Text(
          text = "${prof?.avatar ?: "🏠"} ${prof?.name ?: "Main"}",
          modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
          color = PaperWhite,
          fontSize = 11.sp,
          fontWeight = FontWeight.Bold,
          maxLines = 1,
        )
      }
    }
  }
}

@Composable
private fun RemoteControlTab(
  manifest: RemoteManifest?,
  previewBitmap: Bitmap?,
  isBusy: Boolean,
  onPrevPlugin: () -> Unit,
  onNextPlugin: () -> Unit,
  onCyclePlaylist: (Int) -> Unit,
  onSelectPlaylist: (RemotePlaylist) -> Unit,
  onOkPeek: () -> Unit,
  onRunAction: (RemoteAction) -> Unit,
  onRefreshPreview: () -> Unit,
) {
  val np = manifest?.nowPlaying
  val actions = manifest?.actions ?: emptyList()
  val bannerAction = actions.firstOrNull { it.slot == "banner" }
  val colorActions = listOf("red", "green", "yellow", "blue").mapNotNull { slot -> actions.firstOrNull { it.slot == slot } }
  val extraActions = actions.filter { it.slot == "extra" }

  Column(
    modifier = Modifier
      .fillMaxSize()
      .verticalScroll(rememberScrollState())
      .padding(horizontal = 16.dp, vertical = 14.dp),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.spacedBy(14.dp),
  ) {
    // 1. Live E-Paper Mini Screen (true 800:480 aspect)
    Surface(
      modifier = Modifier.fillMaxWidth().clickable(onClick = onRefreshPreview),
      color = Color(0xFF0A0A0C),
      shape = RoundedCornerShape(16.dp),
      border = BorderStroke(1.5.dp, RemoteBorder),
    ) {
      Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Box(
          modifier = Modifier
            .fillMaxWidth()
            .aspectRatio(800f / 480f)
            .clip(RoundedCornerShape(8.dp))
            .background(PaperWhite),
          contentAlignment = Alignment.Center,
        ) {
          if (previewBitmap != null) {
            Image(
              bitmap = previewBitmap.asImageBitmap(),
              contentDescription = "Live E-Paper Preview",
              modifier = Modifier.fillMaxSize(),
              contentScale = ContentScale.Fit,
            )
          } else {
            Text(
              text = if (manifest == null) "Connecting over Wi-Fi..." else "No preview yet",
              color = Color.DarkGray,
              fontSize = 13.sp,
              fontWeight = FontWeight.Bold,
            )
          }
          if (isBusy) {
            Box(modifier = Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.25f)))
          }
        }
        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.SpaceBetween,
          verticalAlignment = Alignment.CenterVertically,
        ) {
          Column(modifier = Modifier.weight(1f)) {
            Text(
              text = np?.pluginName ?: "InkDeck TRMNL OG",
              color = PaperWhite,
              fontWeight = FontWeight.Bold,
              fontSize = 14.sp,
              maxLines = 1,
              overflow = TextOverflow.Ellipsis,
            )
            val fd = np?.fairDeck
            val sub = buildString {
              append(np?.playlistName ?: "Standard")
              if (fd != null) append(" · Cycle ${fd.cycle} (${fd.seenCount}/${fd.total} seen)")
            }
            Text(sub, color = MutedText, fontSize = 11.sp, fontFamily = FontFamily.Monospace)
          }
          if (np?.hasActivePeek == true) {
            Surface(color = LedAmber, shape = RoundedCornerShape(999.dp)) {
              Text("PEEK 1M", modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp), color = Color.Black, fontSize = 10.sp, fontWeight = FontWeight.Black)
            }
          } else if (np?.pendingActivation == true) {
            Surface(color = LedGreen, shape = RoundedCornerShape(999.dp)) {
              Text("QUEUED", modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp), color = Color.Black, fontSize = 10.sp, fontWeight = FontWeight.Black)
            }
          }
        }
      }
    }

    // Optional live banner action (e.g., Cancel Active 1m Peek)
    bannerAction?.let { act ->
      Button(
        onClick = { onRunAction(act) },
        modifier = Modifier.fillMaxWidth(),
        colors = ButtonDefaults.buttonColors(containerColor = LedAmber, contentColor = Color.Black),
        shape = RoundedCornerShape(12.dp),
      ) {
        Text("✕  ${act.label} — ${act.subtitle}", fontWeight = FontWeight.ExtraBold, fontSize = 13.sp)
      }
    }

    // 2. Classic Ergonomic Universal TV Remote Circular D-Pad
    Box(
      modifier = Modifier
        .size(228.dp)
        .shadow(12.dp, CircleShape)
        .clip(CircleShape)
        .background(
          Brush.radialGradient(
            colors = listOf(Color(0xFF2B2B33), Color(0xFF17171B)),
          ),
        )
        .border(2.dp, RemoteBorder, CircleShape),
      contentAlignment = Alignment.Center,
    ) {
      // UP: Previous Playlist
      DPadKey(
        label = "▲\nPL",
        modifier = Modifier.align(Alignment.TopCenter).padding(top = 12.dp),
        onClick = { onCyclePlaylist(-1) },
      )
      // DOWN: Next Playlist
      DPadKey(
        label = "PL\n▼",
        modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 12.dp),
        onClick = { onCyclePlaylist(1) },
      )
      // LEFT: Previous Plugin
      DPadKey(
        label = "◀",
        modifier = Modifier.align(Alignment.CenterStart).padding(start = 18.dp),
        onClick = onPrevPlugin,
        large = true,
      )
      // RIGHT: Next Plugin
      DPadKey(
        label = "▶",
        modifier = Modifier.align(Alignment.CenterEnd).padding(end = 18.dp),
        onClick = onNextPlugin,
        large = true,
      )
      // CENTER OK: 1-Min Quick Peek
      Surface(
        modifier = Modifier
          .size(86.dp)
          .shadow(8.dp, CircleShape)
          .clip(CircleShape)
          .clickable(onClick = onOkPeek),
        color = PaperWhite,
        shape = CircleShape,
        border = BorderStroke(3.dp, Color(0xFF0E0E11)),
      ) {
        Column(
          modifier = Modifier.fillMaxSize(),
          horizontalAlignment = Alignment.CenterHorizontally,
          verticalArrangement = Arrangement.Center,
        ) {
          Text("OK", color = RemoteChassis, fontSize = 20.sp, fontWeight = FontWeight.Black)
          Text("1M PEEK", color = Color(0xFF4B4A44), fontSize = 9.sp, fontWeight = FontWeight.ExtraBold)
        }
      }
    }

    // 3. Classic 4-Color Universal TV Remote Strip (mapped LIVE from server remoteActions!)
    if (colorActions.isNotEmpty()) {
      Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        colorActions.forEach { act ->
          val bg = when (act.slot) {
            "red" -> KeyRed
            "green" -> KeyGreen
            "yellow" -> KeyYellow
            else -> KeyBlue
          }
          Surface(
            modifier = Modifier
              .weight(1f)
              .height(50.dp)
              .clip(RoundedCornerShape(12.dp))
              .clickable(enabled = act.enabled) { onRunAction(act) },
            color = bg,
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, Color.White.copy(alpha = 0.2f)),
          ) {
            Column(
              modifier = Modifier.fillMaxSize().padding(horizontal = 4.dp),
              horizontalAlignment = Alignment.CenterHorizontally,
              verticalArrangement = Arrangement.Center,
            ) {
              Text(act.label, color = Color.White, fontSize = 11.5.sp, fontWeight = FontWeight.ExtraBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
          }
        }
      }
    }

    // 4. Playlist Channel Rocker Strip (auto-synced from server!)
    val playlists = manifest?.playlists ?: emptyList()
    if (playlists.isNotEmpty()) {
      Column(modifier = Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("PLAYLISTS", color = MutedText, fontSize = 10.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = 1.4.sp)
        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          items(playlists, key = { it.id }) { pl ->
            Surface(
              modifier = Modifier.clip(RoundedCornerShape(12.dp)).clickable { onSelectPlaylist(pl) },
              color = if (pl.isActive) PaperWhite else RemoteKeyBg,
              shape = RoundedCornerShape(12.dp),
              border = BorderStroke(1.dp, if (pl.isActive) PaperWhite else RemoteBorder),
            ) {
              Column(modifier = Modifier.padding(horizontal = 14.dp, vertical = 9.dp)) {
                Text(
                  pl.name,
                  color = if (pl.isActive) RemoteChassis else PaperWhite,
                  fontSize = 13.sp,
                  fontWeight = FontWeight.Bold,
                )
                Text(
                  "${pl.count} plugins · ${pl.seenCount}/${pl.count}",
                  color = if (pl.isActive) Color(0xFF4B4A44) else MutedText,
                  fontSize = 10.sp,
                  fontFamily = FontFamily.Monospace,
                )
              }
            }
          }
        }
      }
    }

    // 5. Dynamic Server Controls (any new server action automatically appears here!)
    if (extraActions.isNotEmpty()) {
      Column(modifier = Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("SERVER CONTROLS (LIVE-SYNCED)", color = MutedText, fontSize = 10.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = 1.4.sp)
        extraActions.chunked(2).forEach { pair ->
          Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            pair.forEach { act ->
              Surface(
                modifier = Modifier
                  .weight(1f)
                  .clip(RoundedCornerShape(12.dp))
                  .clickable(enabled = act.enabled) { onRunAction(act) },
                color = if (act.active) Color(0xFF2B2D3A) else RemoteSurface,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, if (act.active) PaperWhite.copy(alpha = 0.55f) else RemoteBorder),
              ) {
                Column(modifier = Modifier.padding(12.dp)) {
                  Text(act.label, color = PaperWhite, fontSize = 12.5.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                  Text(act.subtitle, color = MutedText, fontSize = 10.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
              }
            }
            if (pair.size == 1) Spacer(modifier = Modifier.weight(1f))
          }
        }
      }
    }

    Spacer(modifier = Modifier.height(6.dp))
  }
}

@Composable
private fun DPadKey(
  label: String,
  modifier: Modifier = Modifier,
  large: Boolean = false,
  onClick: () -> Unit,
) {
  Box(
    modifier = modifier
      .size(if (large) 56.dp else 54.dp)
      .clip(CircleShape)
      .clickable(onClick = onClick),
    contentAlignment = Alignment.Center,
  ) {
    Text(
      text = label,
      color = PaperWhite,
      fontSize = if (large) 22.sp else 11.sp,
      fontWeight = FontWeight.Black,
      lineHeight = 13.sp,
      textAlign = TextAlign.Center,
    )
  }
}

@Composable
private fun ChannelsTab(
  manifest: RemoteManifest?,
  onShow: (RemotePlugin) -> Unit,
  onPeek: (RemotePlugin) -> Unit,
) {
  val plugins = manifest?.plugins ?: emptyList()
  if (plugins.isEmpty()) {
    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
      Text("No plugins in this profile yet.", color = MutedText, fontSize = 14.sp)
    }
    return
  }

  LazyColumn(
    modifier = Modifier.fillMaxSize(),
    contentPadding = PaddingValues(14.dp),
    verticalArrangement = Arrangement.spacedBy(10.dp),
  ) {
    items(plugins, key = { it.id }) { p ->
      Surface(
        color = if (p.isActive) RemoteKeyBg else RemoteSurface,
        shape = RoundedCornerShape(14.dp),
        border = BorderStroke(1.dp, if (p.isOnScreen) LedGreen else if (p.isActive) PaperWhite else RemoteBorder),
      ) {
        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
          Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Surface(color = RemoteChassis, shape = RoundedCornerShape(8.dp), border = BorderStroke(1.dp, RemoteBorder)) {
              Text(
                text = "CH ${p.channel.toString().padStart(2, '0')}",
                modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp),
                color = PaperWhite,
                fontSize = 11.sp,
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.Bold,
              )
            }
            Column(modifier = Modifier.weight(1f)) {
              Text(p.name, color = PaperWhite, fontSize = 14.5.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
              Text(p.description, color = MutedText, fontSize = 11.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
          }
          Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
          ) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
              if (p.isOnScreen) PillBadge("ON SCREEN", LedGreen, Color.Black)
              else if (p.isActive) PillBadge("QUEUED", LedAmber, Color.Black)
              if (p.seenCount == 0) PillBadge("UNSEEN", Color(0xFFFDE68A), Color.Black)
              else if (p.seenCount != null) PillBadge("SEEN ${p.seenCount}×", RemoteKeyBg, MutedText)
              PillBadge(p.mode.uppercase(), RemoteKeyBg, MutedText)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
              OutlinedButton(
                onClick = { onPeek(p) },
                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                modifier = Modifier.height(32.dp),
              ) { Text("1m", fontSize = 11.sp, fontWeight = FontWeight.Bold) }
              Button(
                onClick = { onShow(p) },
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp),
                modifier = Modifier.height(32.dp),
              ) { Text(if (p.isActive) "Active" else "Show", fontSize = 11.sp, fontWeight = FontWeight.Bold) }
            }
          }
        }
      }
    }
  }
}

@Composable
private fun PillBadge(text: String, bg: Color, fg: Color) {
  Surface(color = bg, shape = RoundedCornerShape(999.dp)) {
    Text(
      text = text,
      modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp),
      color = fg,
      fontSize = 9.sp,
      fontWeight = FontWeight.ExtraBold,
      fontFamily = FontFamily.Monospace,
    )
  }
}

@Composable
private fun ServerHubTab(
  manifest: RemoteManifest?,
  onOpenLink: (RemoteQuickLink) -> Unit,
  onRunAction: (RemoteAction) -> Unit,
) {
  val links = manifest?.quickLinks ?: emptyList()
  Column(modifier = Modifier.fillMaxSize().padding(14.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
    Text("ALL INKDECK 2.0 PAGES (AUTO-SYNCED)", color = MutedText, fontSize = 10.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = 1.4.sp)
    LazyVerticalGrid(
      columns = GridCells.Fixed(3),
      horizontalArrangement = Arrangement.spacedBy(10.dp),
      verticalArrangement = Arrangement.spacedBy(10.dp),
      modifier = Modifier.weight(1f),
    ) {
      items(links, key = { it.id }) { link ->
        Surface(
          modifier = Modifier.aspectRatio(1.05f).clip(RoundedCornerShape(14.dp)).clickable { onOpenLink(link) },
          color = RemoteSurface,
          shape = RoundedCornerShape(14.dp),
          border = BorderStroke(1.dp, RemoteBorder),
        ) {
          Column(
            modifier = Modifier.fillMaxSize().padding(8.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
          ) {
            Text(link.icon, fontSize = 24.sp)
            Spacer(modifier = Modifier.height(6.dp))
            Text(
              text = link.title,
              color = PaperWhite,
              fontSize = 11.5.sp,
              fontWeight = FontWeight.Bold,
              textAlign = TextAlign.Center,
              maxLines = 2,
              overflow = TextOverflow.Ellipsis,
            )
          }
        }
      }
    }
    manifest?.actions?.firstOrNull { it.id == "reload-plugins" }?.let { reload ->
      OutlinedButton(
        onClick = { onRunAction(reload) },
        modifier = Modifier.fillMaxWidth(),
      ) { Text("↻  Rescan Server Plugins & Controls") }
    }
  }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun InkDeckWebView(url: String, modifier: Modifier = Modifier) {
  AndroidView(
    modifier = modifier,
    factory = { context ->
      WebView(context).apply {
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        webViewClient = WebViewClient()
        loadUrl(url)
      }
    },
    update = { webView ->
      if (webView.url != url) webView.loadUrl(url)
    },
  )
}
