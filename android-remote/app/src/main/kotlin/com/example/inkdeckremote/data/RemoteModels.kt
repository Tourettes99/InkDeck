package com.example.inkdeckremote.data

data class RemoteProfile(
  val id: String,
  val name: String,
  val avatar: String,
  val color: String,
  val hasPin: Boolean,
  val isActive: Boolean,
  val pluginsCount: Int,
)

data class RemoteDevice(
  val deviceName: String,
  val firmware: String,
  val batteryPct: Int?,
  val rssi: Int?,
  val displayedPluginId: String?,
  val displayedPluginName: String?,
  val sleepingUntilWindow: Boolean,
  val nextSyncAt: String?,
)

data class RemoteFairDeck(
  val cycle: Int,
  val seenCount: Int,
  val total: Int,
  val fairnessPct: Int,
)

data class RemoteNowPlaying(
  val pluginId: String?,
  val pluginName: String,
  val playlistId: String?,
  val playlistName: String,
  val previewUrl: String?,
  val pendingActivation: Boolean,
  val hasActivePeek: Boolean,
  val rotationMode: String,
  val bookingLabel: String?,
  val fairDeck: RemoteFairDeck?,
)

data class RemotePlaylist(
  val id: String,
  val name: String,
  val count: Int,
  val isActive: Boolean,
  val cycle: Int,
  val seenCount: Int,
  val fairnessPct: Int,
)

data class RemotePlugin(
  val channel: Int,
  val id: String,
  val name: String,
  val description: String,
  val mode: String,
  val isActive: Boolean,
  val isOnScreen: Boolean,
  val inActivePlaylist: Boolean,
  val seenCount: Int?,
  val isNextInDeck: Boolean,
  val previewUrl: String?,
)

data class RemoteAction(
  val id: String,
  val label: String,
  val subtitle: String,
  val slot: String,
  val method: String,
  val endpoint: String,
  val bodyJson: String?,
  val active: Boolean,
  val enabled: Boolean,
)

data class RemoteQuickLink(
  val id: String,
  val title: String,
  val path: String,
  val icon: String,
)

data class RemoteManifest(
  val serverName: String,
  val serverVersion: String,
  val activeProfile: RemoteProfile?,
  val profiles: List<RemoteProfile>,
  val device: RemoteDevice?,
  val nowPlaying: RemoteNowPlaying,
  val playlists: List<RemotePlaylist>,
  val plugins: List<RemotePlugin>,
  val actions: List<RemoteAction>,
  val quickLinks: List<RemoteQuickLink>,
)
