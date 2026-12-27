#include "captive_portal.h"
#include "inkdeck_config.h"
#include "display_engine.h"
#include "serial_config.h"
#include <WiFi.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <esp_task_wdt.h>

static const char* PORTAL_HTML = R"rawliteral(
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>InkDeck OS Setup</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #f4f4f0; color: #111; margin: 0; padding: 24px; }
  .card { max-width: 440px; margin: 0 auto; background: #fff; border: 2px solid #111; padding: 24px; box-shadow: 6px 6px 0 #111; }
  h1 { margin: 0 0 6px; font-size: 22px; letter-spacing: -0.02em; }
  p.sub { margin: 0 0 20px; font-size: 13px; color: #555; }
  label { display: block; font-weight: 700; font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; margin: 14px 0 6px; }
  input, select { width: 100%; box-sizing: border-box; padding: 10px 12px; border: 2px solid #111; font-size: 15px; background: #fff; }
  .row { display: flex; gap: 10px; align-items: center; margin-top: 14px; }
  .row input[type=checkbox] { width: auto; }
  button { width: 100%; margin-top: 22px; padding: 13px; background: #111; color: #fff; border: none; font-weight: 700; font-size: 15px; cursor: pointer; }
  button:hover { background: #333; }
  .meta { margin-top: 18px; padding-top: 12px; border-top: 1px solid #ddd; font-size: 12px; color: #666; }
</style>
</head>
<body>
<div class="card">
  <h1>InkDeck OS Setup</h1>
  <p class="sub">100% local e-paper firmware. Connect your device to Wi-Fi and your InkDeck PC server.</p>
  <form method="POST" action="/save">
    <label for="ssid">Wi-Fi Network (2.4 GHz)</label>
    <input id="ssid" name="ssid" required value="%SSID%" placeholder="Your Wi-Fi name">

    <label for="pass">Wi-Fi Password</label>
    <input id="pass" name="pass" type="password" value="%PASS%" placeholder="Wi-Fi password">

    <label for="server">InkDeck PC Server URL</label>
    <input id="server" name="server" required value="%SERVER%" placeholder="http://192.168.1.100:8787">

    <label for="name">Device Name</label>
    <input id="name" name="name" value="%NAME%" placeholder="InkDeck-OG">

    <label for="token">API Token (optional)</label>
    <input id="token" name="token" value="%TOKEN%" placeholder="Leave blank if open on LAN">

    <label for="panel">Panel LUT Profile</label>
    <select id="panel" name="panel">
      <option value="0" %P0%>TRMNL OG Standard (Default)</option>
      <option value="1" %P1%>Gen2 Panel</option>
      <option value="2" %P2%>Darker 4-Gray Contrast LUT</option>
    </select>

    <div class="row">
      <input id="flip180" name="flip180" type="checkbox" value="1" %FLIP%>
      <label for="flip180" style="margin:0;text-transform:none;">Rotate display 180&deg;</label>
    </div>

    <button type="submit">Save &amp; Connect</button>
  </form>
  <div class="meta">Firmware v%VER% &bull; Device ID: %ID% &bull; Battery: %BATT%%</div>
</div>
</body>
</html>
)rawliteral";

struct TemplateToken {
  const char* key;
  String      value;
};

// Single-pass placeholder substitution: user-supplied values are never re-scanned,
// so an SSID/password containing "%PASS%" or "%P0%" cannot be re-substituted.
static String renderTemplate(const char* tmpl, const TemplateToken* tokens, size_t count) {
  String out;
  out.reserve(strlen(tmpl) + 512);
  size_t i = 0;
  while (tmpl[i] != '\0') {
    if (tmpl[i] == '%') {
      size_t j = i + 1;
      while (tmpl[j] != '\0' && tmpl[j] != '%' && (j - i) <= 10) ++j;
      if (tmpl[j] == '%') {
        String key(tmpl + i, j - i + 1);
        bool hit = false;
        for (size_t k = 0; k < count; ++k) {
          if (key == tokens[k].key) {
            out += tokens[k].value;
            hit = true;
            break;
          }
        }
        if (hit) {
          i = j + 1;
          continue;
        }
      }
    }
    out += tmpl[i++];
  }
  return out;
}

static String escapeHtml(const String& s) {
  String out;
  out.reserve(s.length() + 16);
  for (size_t i = 0; i < s.length(); ++i) {
    char c = s[i];
    if (c == '&') out += "&amp;";
    else if (c == '"') out += "&quot;";
    else if (c == '<') out += "&lt;";
    else if (c == '>') out += "&gt;";
    else out += c;
  }
  return out;
}

void runCaptiveSetupPortal(DeviceConfig& cfg, const String& deviceId, int batteryMv, int batteryPct) {
  String suffix = deviceId.length() >= 4 ? deviceId.substring(deviceId.length() - 4) : deviceId;
  suffix.toUpperCase();
  String apName = "InkDeck-Setup-" + suffix;

  WiFi.mode(WIFI_AP);
  WiFi.softAP(apName.c_str());
  delay(150);
  IPAddress apIp = WiFi.softAPIP();
  String apIpStr = apIp.toString();

  Serial.printf("[PORTAL] AP started: %s (%s)\n", apName.c_str(), apIpStr.c_str());
  displayShowSetupScreen(apName.c_str(), apIpStr.c_str(), deviceId.c_str(),
                         batteryPct, cfg.panelVariant, cfg.flip180);

  DNSServer dnsServer;
  dnsServer.start(53, "*", apIp);

  WebServer server(80);
  bool saved = false;

  auto renderPage = [&]() {
    const TemplateToken tokens[] = {
      {"%SSID%",   escapeHtml(cfg.wifiSsid)},
      {"%PASS%",   escapeHtml(cfg.wifiPass)},
      {"%SERVER%", escapeHtml(cfg.serverUrl.isEmpty() ? String("http://192.168.1.100:8787") : cfg.serverUrl)},
      {"%NAME%",   escapeHtml(cfg.deviceName)},
      {"%TOKEN%",  escapeHtml(cfg.deviceToken)},
      {"%VER%",    INKDECK_VERSION},
      {"%ID%",     escapeHtml(deviceId)},
      {"%BATT%",   String(batteryPct)},
      {"%P0%",     cfg.panelVariant == 0 ? "selected" : ""},
      {"%P1%",     cfg.panelVariant == 1 ? "selected" : ""},
      {"%P2%",     cfg.panelVariant == 2 ? "selected" : ""},
      {"%FLIP%",   cfg.flip180 ? "checked" : ""},
    };
    String html = renderTemplate(PORTAL_HTML, tokens, sizeof(tokens) / sizeof(tokens[0]));
    server.send(200, "text/html", html);
  };

  server.on("/", HTTP_GET, renderPage);
  server.on("/save", HTTP_POST, [&]() {
    String ssid = server.arg("ssid");
    String srv  = server.arg("server");
    ssid.trim();
    srv.trim();
    String normalizedSrv = storageNormalizeServerUrl(srv);
    if (ssid.isEmpty() || normalizedSrv.length() <= 7) {
      server.send(400, "text/html",
                  "<!doctype html><html><body style='font-family:sans-serif;padding:32px;text-align:center;'>"
                  "<h2>Missing fields</h2><p>Wi-Fi network and a valid server URL are required.</p>"
                  "<p><a href='/'>Back</a></p></body></html>");
      return;
    }

    int pv = server.arg("panel").toInt();
    if (pv < 0 || pv > 2) pv = 0;

    cfg.wifiSsid     = ssid;
    cfg.wifiPass     = server.arg("pass");
    cfg.serverUrl    = normalizedSrv;
    cfg.deviceName   = server.arg("name");
    cfg.deviceToken  = server.arg("token");
    cfg.panelVariant = static_cast<uint8_t>(pv);
    cfg.flip180      = server.hasArg("flip180");

    storageSaveConfig(cfg);
    storageClearErrors();
    g_rtc.lastFrameHash[0] = '\0';

    server.send(200, "text/html",
                "<!doctype html><html><body style='font-family:sans-serif;padding:32px;text-align:center;'>"
                "<h2>Saved!</h2><p>InkDeck is restarting and connecting to your server...</p></body></html>");
    saved = true;
  });
  server.onNotFound(renderPage);
  server.begin();

  const uint32_t portalTimeoutMs = 10UL * 60UL * 1000UL;
  uint32_t startMs = millis();

  while (!saved && (millis() - startMs) < portalTimeoutMs) {
    dnsServer.processNextRequest();
    server.handleClient();
    if (serialConfigPollOnce(cfg, deviceId, batteryMv, batteryPct)) {
      saved = true;
      break;
    }
    esp_task_wdt_reset();
    delay(10);
  }

  delay(400);
  server.stop();
  dnsServer.stop();
  WiFi.softAPdisconnect(true);
  WiFi.mode(WIFI_OFF);

  if (saved) {
    ESP.restart();
  }
}
