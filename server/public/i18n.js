// Lightweight, full-app Danish -> English UI chrome translator for InkDeck Studio & subpages.
// Leaves plugin names, user notes, and external content untouched.
(function () {
  const EXACT = {
    // Topbar & Common
    'Klar': 'Ready',
    'Indlæser...': 'Loading...',
    'Opdatér': 'Refresh',
    'Luk': 'Close',
    '× Luk': '× Close',
    'Gem': 'Save',
    'Slet': 'Delete',
    'Opret': 'Create',
    'Alle': 'All',
    'Ingen': 'None',
    'Aktiver': 'Activate',
    'Aktiv': 'Active',
    'Aktiv ✓': 'Active ✓',
    'Ignorér': 'Ignore',
    'Ignoreret — gælder alle ugedage': 'Ignored — applies to all weekdays',
    'Ignoreret — gælder alle dage i måneden': 'Ignored — applies to all days of month',
    'Ignoreret — gælder hele året': 'Ignored — applies all year',
    'Ignoreret — ingen fast start/slut dato': 'Ignored — no fixed date range',
    'Slå': 'Toggle',
    'til på de felter der skal gælde — alt med': 'on for fields that should apply — anything set to',
    'bliver ikke begrænset.': 'is ignored.',
    '1-bit tekst': '1-bit text',
    '1-bit manga': '1-bit manga',
    '4-gray vektor': '4-gray vector',
    '4-gray shader': '4-gray shader',
    '4-gray foto': '4-gray photo',
    '4-gray hybrid': '4-gray hybrid',
    'Søg plugin...': 'Search plugin...',
    'Søg titel, beskrivelse eller skaber...': 'Search title, description, or creator...',
    'Søg titel, beskrivelse eller note...': 'Search title, description, or note...',
    'Søg plugin, action, fejl...': 'Search plugin, action, error...',
    'Vist': 'Shown',
    'gange (': 'times (',
    'af alle årets skærmopdateringer). Travleste måned var': 'of all screen updates this year). Busiest month was',
    'Derudover sprang enheden': 'In addition, the device skipped',
    'uændrede tjek over for at spare strøm.': 'unchanged checks to save power.',
    'Vægtet over 7-dages tidsplan': 'Weighted over 7-day schedule',
    'Ved nuværende': 'At current',
    'Samlet strømforbrug': 'Total power usage',
    'Strøm:': 'Power:',
    'Strøm': 'Power',
    'Bemærk:': 'Note:',
    "https://trmnl.com/plugins kræver login (/login), så officielle plugins hentes automatisk fra TRMNL's offentlige katalog (trmnl.com/integrations).": "https://trmnl.com/plugins requires login (/login), so official plugins are automatically fetched from TRMNL's public catalog (trmnl.com/integrations).",
    'Aktiv og booket lige nu — ændringer gælder fra næste sync.': 'Active and booked right now — changes apply from next sync.',
    'Strømspare-hvile aktiv udenfor opdateringsspændet — næste opdatering når spændet åbner.': 'Power-saving sleep active outside update window — next update when the window opens.',
    'Enheden kører 100% trådløst over Wi-Fi inkl. OTA firmware-opdateringer, så du behøver ikke USB-kabel i daglig brug.': 'The device runs 100% wirelessly over Wi-Fi including OTA firmware updates — no USB cable needed for daily use.',
    'Brug Automatisk til daglig drift (viser kun kl. 08:00–09:10 dansk tid og nedtælling resten af døgnet).': 'Use Automatic for daily operation (shows only 08:00–09:10 Danish time and a countdown the rest of the day).',
    'Du har ingen gemte pins endnu. Gå til': 'You have no saved pins yet. Go to',
    'i menuen og klik': 'in the menu and click',
    'på de plugins/recipes du vil sammenligne eller sende til din AI-agent.': 'on the plugins/recipes you want to compare or send to your AI agent.',
    'Åbn menu': 'Open menu',
    'Luk menu': 'Close menu',
    'Åbn på TRMNL': 'Open on TRMNL',
    'Vælg år': 'Select year',
    'Vælg måned': 'Select month',
    'Filtrér måned': 'Filter month',
    'Vælg playliste': 'Select playlist',
    'Vælg playliste til strømprofil': 'Select playlist power profile',
    'Næste plugin i playlisten': 'Next plugin in playlist',
    'Forrige plugin i playlisten': 'Previous plugin in playlist',
    'Planlæg hvornår playlister vises': 'Schedule when playlists are displayed',
    'Hurtig visning i 1 min (opdaterer hvert 20. sek med optæller)': '1-min Quick Peek (updates every 20s with countdown)',
    'Justér strømprofil for denne playliste': 'Edit power profile for this playlist',
    'Sparet med dine indstillinger': 'Saved with your settings',
    'Sparer strøm!': 'Saving power!',
    'Beregner...': 'Calculating...',
    'Genindlæs': 'Reload',
    'Planlæg': 'Schedule',
    '+ Ny': '+ New',
    'Vis nu': 'Show now',
    '1 min': '1 min',
    '1 min visning': '1 min peek',
    'Næste →': 'Next →',
    '← Forrige': '← Previous',
    'Rå browser-render': 'Raw browser render',
    'Rå browser': 'Raw browser',
    'Re-Render': 'Re-render',
    'Anti-Burn-In Clean': 'Anti-Burn-In Clean',
    'Måned': 'Month',
    'Dag': 'Day',
    'Tid': 'Time',
    'Type': 'Type',
    'Detaljer': 'Details',
    'Status': 'Status',
    'mangler': 'missing',
    'Gemt': 'Saved',
    'Booket': 'Booked',
    'Fallback': 'Fallback',

    // Months (safe globally)
    'Januar': 'January', 'Februar': 'February', 'Marts': 'March', 'April': 'April',
    'Maj': 'May', 'Juni': 'June', 'Juli': 'July', 'August': 'August',
    'September': 'September', 'Oktober': 'October', 'November': 'November', 'December': 'December',
    'Man': 'Mon', 'Tir': 'Tue', 'Ons': 'Wed', 'Tor': 'Thu', 'Fre': 'Fri', 'Lør': 'Sat', 'Søn': 'Sun',

    // Studio (index.html)
    'Enheds-telemetri (TRMNL OG)': 'Device telemetry (TRMNL OG)',
    'Ingen enhed synkroniseret endnu.': 'No device synced yet.',
    'Afventer enheds-status...': 'Waiting for device status...',
    'Afspilning & Strømbesparelse': 'Playback & Power Saving',
    'Generelt': 'Global',
    'Tilstand': 'Mode',
    'Enkelt valgt plugin (bliver på skærmen)': 'Single selected plugin (stays on screen)',
    'Automatisk playlist-rotation': 'Automatic playlist rotation',
    'Generelt (alle)': 'Global (all)',
    'Per playliste': 'Per playlist',
    'Vælg playliste at justere strømprofil for': 'Choose playlist power profile to edit',
    'Brug egen strømprofil for denne playliste': 'Use custom power profile for this playlist',
    'Søvntid mellem opdateringer': 'Sleep time between updates',
    '7 dage': '7 days',
    'Opdatér kun i et bestemt spænd (spar strøm udenfor)': 'Update only inside an active time window',
    'Aktiv fra kl.': 'Active from',
    'Aktiv til kl.': 'Active until',
    'Strømforbrug & Batteriestimat': 'Power usage & Battery estimate',
    '7-dages estimat': '7-day estimate',
    'Forbrug per playliste': 'Usage per playlist',
    'Avanceret: Førstegangs USB-C opsætning (kun nødvendig hvis enheden ikke har Wi-Fi endnu)': 'Advanced: First-time USB-C setup (only needed if the device has no Wi-Fi yet)',
    'Scan COM-porte': 'Scan COM ports',
    'Klik Scan COM-porte hvis tilsluttet': 'Click Scan COM ports if connected',
    'Send til USB-enhed': 'Send to USB device',
    'Plugins & Playlister': 'Plugins & Playlists',
    'Automatisk E-Paper AI-Motor (C++17)': 'Automatic E-Paper AI Engine (C++17)',
    'Plugin standard-interval (sek)': 'Plugin default interval (sec)',
    'Avanceret: Redigér rå JSON': 'Advanced: Edit raw JSON',
    'Gem & Opdatér Skærm': 'Save & Refresh Screen',
    'Playlist Tidsplan & Booking': 'Playlist Schedule & Booking',
    'Book hvornår hver playliste vises. Allerede reserverede tidsrum kan ikke dobbeltbookes.': 'Book when each playlist is shown. Reserved time slots cannot overlap.',
    'Automatisk tidsplan aktiv': 'Automatic scheduling enabled',
    'Standard når intet er booket:': 'Default when nothing is booked:',
    'Reserverede tidsrum (24 timer)': 'Reserved slots (24 hours)',
    'Vis dato:': 'Show date:',
    'Redigerer booking...': 'Editing booking...',
    'Annullér redigering': 'Cancel edit',
    'Playliste der skal vises': 'Playlist to display',
    'Justér strømprofil →': 'Edit power profile →',
    'Klokkeslæt (TT:MM – TT:MM)': 'Time of day (HH:MM – HH:MM)',
    'Kun i det valgte tidsrum': 'Only within selected hours',
    'Fra kl.': 'From',
    'Til kl.': 'To',
    'Ugedage': 'Weekdays',
    'Kun valgte ugedage': 'Only selected weekdays',
    'Månedlig (dag i måneden)': 'Monthly (day of month)',
    'Kun mellem disse datoer hver måned': 'Only between these days each month',
    'Fra dag (1–31)': 'From day (1–31)',
    'Til dag (1–31)': 'To day (1–31)',
    'Årlig dato / måned': 'Annual date range',
    'Kun i denne årlige periode': 'Only during this annual period',
    'Fra dato (årligt)': 'From date (annual)',
    'Til dato (årligt)': 'To date (annual)',
    'Bestemt periode (Fra – Til)': 'Specific date range (From – To)',
    'Kun mellem eksakt start og slut': 'Only between exact start and end',
    'Fra dato & kl.': 'From date & time',
    'Til dato & kl.': 'To date & time',
    'Tjekker tilgængelighed...': 'Checking availability...',
    'Book tidsrum': 'Book time slot',
    'NÆSTE PÅ SKÆRM': 'UP NEXT',
    'PÅ SKÆRM NU': 'ON SCREEN',
    'PÅ SKÆRM': 'ON SCREEN',
    'AKTIV': 'ACTIVE',
    'Tekst / QR / UI': 'Text / QR / UI',
    'Manga / Screentone': 'Manga / Screentone',
    'Hybrid UI + Billede/Art': 'Hybrid UI + Media/Art',
    'Vektor / Grafik': 'Vector / Graphic',
    'Generativ Shader': 'Generative Shader',
    'Foto / Portræt': 'Photo / Portrait',

    // Gallery
    'Plugin-galleri · InkDeck 2.0': 'Plugin Gallery · InkDeck 2.0',
    'Galleri': 'Gallery',
    "Auto-opdaterede PNG'er": 'Auto-updated PNGs',
    'Plugin-galleri': 'Plugin Gallery',
    "Opdatér alle PNG'er": 'Refresh all PNGs',
    'Se årstidslinje →': 'View year timeline →',
    '2-bit (4-gray)': '2-bit (4-gray)',
    '1-bit (S/H)': '1-bit (B/W)',
    'Alle playlister': 'All playlists',
    'Indlæser plugin-galleri...': 'Loading plugin gallery...',
    "Gemte PNG'er": 'Saved PNGs',
    'Samlet størrelse': 'Total size',
    'Sort/hvid (1-bit)': 'Monochrome (1-bit)',
    'Erstat PNG': 'Replace PNG',
    'Re-render & erstat PNG': 'Re-render & replace PNG',
    'Vis på TRMNL nu': 'Show on TRMNL now',
    'Download PNG': 'Download PNG',
    'Klik for 1:1 visning': 'Click for 1:1 view',
    'Ikke rendret endnu': 'Not rendered yet',
    'Vises på skærm nu': 'Showing on screen',
    'Vågner / synker...': 'Waking / syncing...',
    'Afventer enhed': 'Waiting for device',
    'Afventer første Wi-Fi sync fra din TRMNL OG.': 'Waiting for first Wi-Fi sync from your TRMNL OG.',
    '1-min visning i kø': '1-min peek queued',
    'KLAR I KØ': 'QUEUED',
    'Klar i kø': 'Queued',
    'På skærm nu': 'On screen',
    'Næste på skærm': 'Up next',
    'Enhed': 'Device',
    'auto · 1-bit tekst': 'auto · 1-bit text',
    'auto · 1-bit manga': 'auto · 1-bit manga',
    'auto · 4-gray vektor': 'auto · 4-gray vector',
    'auto · 4-gray shader': 'auto · 4-gray shader',
    'auto · 4-gray foto': 'auto · 4-gray photo',
    'auto · 4-gray hybrid': 'auto · 4-gray hybrid',
    'Klik på et plugin for at vise det på skærmen. Kryds af hvilke plugins der skal være i denne playliste.': 'Click a plugin to display it on screen. Check which plugins belong in this playlist.',
    'Gemmer dine Studio-præferencer lokalt i': 'Stores your Studio preferences locally in',
    'og gælder på tværs af alle sider.': 'and applies across all pages.',
    'Hardware-rotation og panelvariant styres i firmwarens opsætningsportal (hold knappen bagpå ~7 sek.) — 4-gray rækkefølgen': 'Hardware rotation and panel variant are set in the firmware setup portal (hold rear button ~7s) — the 4-gray order',
    'korrigeres automatisk trådløst på serveren.': 'is automatically corrected wirelessly by the server.',
    'Hvert plugins nyeste render gemmes automatisk som PNG i': "Each plugin's latest render is saved automatically as a PNG in",
    'og erstatter altid det gamle billede ved re-render.': 'and always replaces the previous image on re-render.',
    'En samlet tidslinje over alt, hvad din TRMNL OG har vist gennem året — gemt permanent i': 'A complete timeline of everything your TRMNL OG displayed throughout the year — saved permanently in',
    'Samler alle dine playlister, bookinger, strømprofiler, tidslinje, pins og logs i én JSON-fil. Ved gendannelse oprettes automatisk et sikkerheds-snapshot i': 'Bundles all your playlists, bookings, power profiles, timeline, pins, and logs into one JSON file. Restoring creates a safety snapshot in',
    'først.': 'first.',
    'Klik her for at vælge en': 'Click here to choose an',
    'fil': 'file',
    'Hentet fra offentlige TRMNL': 'Fetched from public TRMNL',
    'og': 'and',
    '. Pin dine favoritter og kopiér en klar': '. Pin your favorites and copy a ready',
    '• Ca.': '• Approx.',
    'Pin dine favoritter og kopiér en klar': 'Pin your favorites and copy a ready',
    'for at bygge din egen forbedrede HTML/CSS/JS-udgave i InkDeck.': 'to build your own improved HTML/CSS/JS version in InkDeck.',
    'AI-agent prompt': 'AI agent prompt',
    'Hurtig, kompakt liste med udvidelige linjer, egne noter og side-om-side sammenligning — så både du og din AI-agent (': 'Compact list with expandable rows, personal notes, and side-by-side comparison — so you and your AI agent (',
    ') lynhurtigt kan vælge næste plugin.': ') can quickly pick the next plugin.',
    'Ingen plugins matcher filteret.': 'No plugins match the filter.',

    // Timeline
    'Årstidslinje · InkDeck 2.0': 'Year Timeline · InkDeck 2.0',
    'Årstidslinje': 'Year Timeline',
    'Årets overblik': 'Year in Review',
    'Dit år med InkDeck': 'Your Year with InkDeck',
    'Åbn plugin-galleri →': 'Open plugin gallery →',
    '365-dages aktivitetskort': '365-day activity heatmap',
    'Mindre': 'Less',
    'Mere': 'More',
    'Hold musen over en dag for detaljer — klik for at filtrere tidslinjen.': 'Hover a day for details — click to filter the timeline.',
    'Visninger pr. måned': 'Displays per month',
    'Klik en måned for filter': 'Click a month to filter',
    'Top plugins i år': 'Top plugins this year',
    'Kronologisk tidslinje': 'Chronological timeline',
    'Alle måneder': 'All months',
    'Alle plugins': 'All plugins',
    'Nulstil filter': 'Reset filter',
    'Vis flere': 'Show more',
    'Aktive dage': 'Active days',
    'Længste streak': 'Longest streak',
    'Unikke plugins': 'Unique plugins',
    'Travleste time': 'Busiest hour',
    'Knap (næste)': 'Button (next)',
    'Hurtig visning': 'Quick Peek',
    'Opstart': 'Boot',

    // Calendar
    'Årskalender · InkDeck 2.0': 'Year Calendar · InkDeck 2.0',
    'Årskalender': 'Year Calendar',
    'Playliste-plan': 'Playlist Plan',
    'Årskalender & planlægger': 'Year Calendar & Planner',
    'Hele årets playliste-bookinger samlet på én side. Klik på en dag for at se tidsplanen time for time.': 'All playlist bookings for the entire year in one view. Click any day to inspect its hour-by-hour schedule.',
    'Redigér bookinger i Studio': 'Edit bookings in Studio',
    'Playliste-farvekoder': 'Playlist color legend',
    'Planlægning aktiv': 'Scheduling active',
    'Planlægning slået fra': 'Scheduling disabled',
    'Valgt dag': 'Selected day',
    'Kun bookede': 'Booked only',
    'Alle dage hvor playlisten kører': 'Any day the playlist runs',
    'Kun dage hvor den fylder mest': 'Only days where it dominates',
    'Hele året (12 mdr.)': 'Full year (12 months)',

    // Recharge
    'Opladningsplan · InkDeck 2.0': 'Recharge Planner · InkDeck 2.0',
    'Opladning': 'Recharge',
    'Simpel påmindelse': 'Simple Reminder',
    'Opladningsplan': 'Recharge Planner',
    'En enkel påmindelse om, hvornår din TRMNL OG bør oplades igen ud fra dine nuværende strømprofiler.': 'A simple reminder of when to recharge your TRMNL OG based on your current power profiles.',
    'Tilføj til kalender (.ics)': 'Add to calendar (.ics)',
    'Juster grænse': 'Adjust threshold',
    'Alt fint': 'Healthy',
    'Lade snart': 'Charge soon',
    'Lad op nu': 'Charge now',
    'Afventer telemetri': 'Waiting for telemetry',
    'Ingen batterimåling modtaget endnu': 'No battery reading received yet',
    'Tid til at oplade din TRMNL OG nu': 'Time to recharge your TRMNL OG now',
    'Hurtig justering af påmindelse': 'Quick reminder settings',
    'Mind mig om at oplade ved (%)': 'Remind me to charge at (%)',
    'Skift til "Lade snart" (dage før)': 'Switch to "Charge soon" (days before)',
    'Gem & genberegn': 'Save & recalculate',
    'Dage til 0% (est.)': 'Days to 0% (est.)',
    'Forbrug pr. dag': 'Usage per day',
    'Opvågninger / dag': 'Wakes / day',
    'Fuld opladning': 'Full charge',
    'Tallene er et estimat ud fra din strømplan.': 'Numbers are estimated from your power schedule.',

    // Health
    'Enhedsstatus & Log · InkDeck 2.0': 'Device Health & Log · InkDeck 2.0',
    'Enhedsstatus': 'Device Health',
    'Enhedsstatus & synk-log': 'Device Health & Sync Log',
    'Følg batteri, Wi-Fi-signal, firmware, refreshes og søg i de seneste server- og enhedshændelser.': 'Track battery, Wi-Fi signal, firmware, refreshes, and search recent server and device events.',
    'Eksportér CSV': 'Export CSV',
    'TRMNL OG detaljer': 'TRMNL OG details',
    'Søgbar synk- & renderlog': 'Searchable sync & render log',
    'Alle typer': 'All types',
    'Action / Trigger': 'Action / Trigger',
    'Batteri': 'Battery',
    'Refreshes i alt': 'Total refreshes',
    'Sprunget over': 'Skipped',
    'Aktiv / Sund': 'Active / Healthy',
    'Fejl rapporteret': 'Error reported',
    'Sover længe': 'Long sleep',
    'Afventer enhed': 'Waiting for device',
    'Enhedsnavn / ID': 'Device name / ID',
    'IP-adresse': 'IP address',
    'Batterispænding': 'Battery voltage',
    'På skærm nu': 'On screen now',
    'Sidste synk': 'Last sync',
    'Næste planlagte synk': 'Next scheduled sync',
    'Sidste fejl': 'Last error',
    'Fast-refresh streak': 'Fast-refresh streak',
    'Tidslinje-poster i alt': 'Timeline entries total',
    'Ingen loglinjer matcher søgningen.': 'No log entries match your search.',

    // Backup
    'Backup & Gendan · InkDeck 2.0': 'Backup & Restore · InkDeck 2.0',
    'Eksport & Gendan': 'Export & Restore',
    'Backup & gendan': 'Backup & Restore',
    'Eksportér backup': 'Export backup',
    'Download JSON-backup': 'Download JSON backup',
    'Gendan fra backup-fil': 'Restore from backup file',
    'Gendan valgte filer': 'Restore selected files',
    'Seneste sikkerheds-snapshots': 'Recent safety snapshots',
    'Ingen snapshots endnu.': 'No snapshots yet.',
    'Playlister, bookinger, strømprofiler & config': 'Playlists, bookings, power profiles & config',
    'Tema, sprog & visningsindstillinger': 'Theme, language & display settings',
    'Årstidslinje (permanent visningslog)': 'Year timeline (permanent display log)',
    'Gemte inspiration-pins & noter': 'Saved inspiration pins & notes',
    'Opgaver nået-log (/done)': 'Completed tasks log (/done)',
    'Dagsrytme-tællere (/intake)': 'Daily counters (/intake)',
    'Acrylic Vejrkort-samling (/cards)': 'Acrylic Weather Cards collection (/cards)',
    'Fox Manga kampagne-tilstand': 'Fox Manga campaign state',
    'Familie Polaroid rotation': 'Family Polaroid rotation',
    'Telemetri-historik': 'Telemetry history',

    // Settings
    'Indstillinger · InkDeck 2.0': 'Settings · InkDeck 2.0',
    'Indstillinger': 'Settings',
    'Tema & Skærm': 'Theme & Display',
    'Tema & skærmindstillinger': 'Theme & display settings',
    'Gem indstillinger': 'Save settings',
    'Udseende & sprog': 'Appearance & language',
    'Farvetema': 'Color theme',
    'Lyst (e-papir papir-look)': 'Light (e-paper look)',
    'Mørkt (Dark Mode)': 'Dark (Dark Mode)',
    'Menu-sprog': 'Interface language',
    'Standard Hurtig visning (sekunder)': 'Default Quick Peek (seconds)',
    'Hurtig visning opdateringsinterval (sekunder)': 'Quick Peek refresh step (seconds)',
    'TRMNL OG skærmkalibrering': 'TRMNL OG display calibration',
    'Billedmotor': 'Image engine',
    'Automatisk C++17 (6 profiler)': 'Automatic C++17 (6 profiles)',
    'Aktiv 4-gray mapping': 'Active 4-gray wire map',
    'Opløsning & bitdybde': 'Resolution & bit depth',
    'Panel-variant (reference til firmware)': 'Panel variant (firmware reference)',
    '0 — Standard TRMNL OG 4-gray': '0 — Standard TRMNL OG 4-gray',
    '1 — Gen 2 panel': '1 — Gen 2 panel',
    '2 — Mørkere V2 4-gray LUT': '2 — Darker V2 4-gray LUT',
    'Notér 180° roteret montering (reference)': 'Note 180° rotated mounting (reference)',
    'Opladnings-påmindelser': 'Recharge reminders',
    'Åbn opladningsplan →': 'Open recharge planner →',
    'Anbefal opladning ved (%)': 'Recommend charging at (%)',
    'Advar så mange dage før': 'Warn days before',

    // Inspiration & Saved Pins
    'Inspiration · InkDeck 2.0': 'Inspiration · InkDeck 2.0',
    'Pinterest-væg': 'Pinterest Board',
    'Inspiration til nye plugins': 'Inspiration for new plugins',
    'Hent nyeste': 'Fetch latest',
    'Hent flere sider': 'Load more pages',
    'Kun med skærmbilleder': 'With screen previews only',
    'Henter inspiration fra trmnl.com...': 'Fetching inspiration from trmnl.com...',
    'Åbn på TRMNL ↗': 'Open on TRMNL ↗',
    'Kopiér AI-prompt': 'Copy AI prompt',
    'Kopiér': 'Duplicate',
    'Kopiér valgt playliste (samme plugins og strømprofil)': 'Duplicate selected playlist (same plugins and power profile)',
    'Gemte Pins & Sammenlign · InkDeck 2.0': 'Saved Pins & Compare · InkDeck 2.0',
    'Live Inspiration-fliser': 'Live Inspiration Tiles',
    'Nyeste': 'Newest',
    'Gamle': 'Oldest',
    '⏸ Pause': '⏸ Pause',
    '▶ Afspil': '▶ Play',
    '⏸ Sat på pause': '⏸ Paused',
    '↻ Auto-indlæser flere sider...': '↻ Auto-loading more pages...',
    'Smart Fair Deck (ingen nulstilling)': 'Smart Fair Deck (no daily reset)',
    'Sekventiel (husker plads)': 'Sequential (resumes cursor)',
    'Ny runde': 'New cycle',
    'IKKE VIST': 'UNSEEN',
    'NÆSTE I KØ': 'NEXT UP',
    'Auto-tilpas tempo så hele playlisten ses i hvert booking-vindue (bevarer 1t batteri når fra)': 'Auto-fit pace so every plugin appears in each booking window (keeps 1h battery when off)',
    'Auto-tilpas tempo så hele playlisten ses i hvert booking-vindue': 'Auto-fit pace so every plugin appears in each booking window',
    'Ingen flere elementer i denne flise': 'No more items in this tile',
    'Klik billedet for at se flere detaljer.': 'Click the image to see more details.',
    'Gemte Pins': 'Saved Pins',
    'Gemte pins fra Inspiration': 'Saved Pins from Inspiration',
    'Gå til Inspiration': 'Go to Inspiration',
    'Side-om-side sammenligning': 'Side-by-side comparison',
    'Indlæser dine gemte pins...': 'Loading your saved pins...',
    'Gem note': 'Save note',
    'Fjern pin': 'Remove pin',
    'Note til dig eller din AI-agent': 'Note for you or your AI agent',
    'Ingen beskrivelse tilgængelig.': 'No description available.',
    'Ingen gemte pins matcher søgningen.': 'No saved pins match your search.',
    'Ingen plugins eller recipes matcher din søgning.': 'No plugins or recipes match your search.',
  };

  // Dynamic patterns with numbers/dates
  const PATTERNS = [
    [/^Dit år med InkDeck · (\d+)$/, 'Your Year with InkDeck · $1'],
    [/^Årskalender & planlægger · (\d+)$/, 'Year Calendar & Planner · $1'],
    [/^Visninger i (\d+)$/, 'Displays in $1'],
    [/^MEST VIST I (\d+)$/, 'MOST SHOWN IN $1'],
    [/^(\d+) dage$/, '$1 days'],
    [/^(\d+) dag$/, '$1 day'],
    [/^(\d+) visninger · (\d+) aktive dage$/, '$1 displays · $2 active days'],
    [/^(\d+) registrerede visninger$/, '$1 recorded displays'],
    [/^(\d+) gemte pins$/, '$1 saved pins'],
    [/^(\d+) filer klar$/, '$1 files ready'],
    [/^(\d+) loglinjer vist$/, '$1 log entries shown'],
    [/^(\d+)\/(\d+) dage har bookinger$/, '$1/$2 days have bookings'],
    [/^(\d+) dage vist$/, '$1 days shown'],
    [/^(\d+) \/ (\d+) dage matcher filteret$/, '$1 / $2 days match filter'],
    [/^(\d+)\/(\d+) PNG'er · (.+)$/, '$1/$2 PNGs · $3'],
    [/^↻ Indekserer katalog \(S(\d+)\/(\d+) · (\d+)\)$/, '↻ Indexing catalog (P$1/$2 · $3)'],
    [/^● Live · 10m · Komplet \((\d+)\)$/, '● Live · 10m · Complete ($1)'],
    [/^Fair Deck · Cyklus (\d+) \((\d+)% fair\)$/, 'Fair Deck · Cycle $1 ($2% fair)'],
    [/^Sekventiel · Cyklus (\d+) \((\d+)% fair\)$/, 'Sequential · Cycle $1 ($2% fair)'],
    [/^(\d+)\/(\d+) set$/, '$1/$2 seen'],
    [/^SET (\d+)×$/, 'SEEN $1×'],
    [/^Næste i kø: (.+)$/, 'Next up: $1'],
    [/^Auto-tilpas aktiv: (.+) pr\. plugin i vinduet$/, 'Auto-pace active: $1 per plugin in window'],
    [/^Kopiér samlet AI-prompt \((\d+)\)$/, 'Copy combined AI prompt ($1)'],
    [/^Kopierer playlisten "(.+)"\.\.\.$/, 'Duplicating playlist "$1"...'],
    [/^Kopierede "(.+)" til "(.+)"$/, 'Duplicated "$1" as "$2"'],
    [/^Sammenlign valgte \((\d+)\)$/, 'Compare selected ($1)'],
    [/^Alle \((\d+)\)$/, 'All ($1)'],
    [/^Recipes \((\d+)\)$/, 'Recipes ($1)'],
    [/^Plugins \((\d+)\)$/, 'Plugins ($1)'],
    [/^Pinned ★ \((\d+)\)$/, 'Pinned ★ ($1)'],
    [/^Dage til (\d+)%$/, 'Days to $1%'],
    [/^Påmindelsesgrænse: (\d+)%$/, 'Reminder threshold: $1%'],
    [/^Næste opladning: (.+)$/, 'Next charge: $1'],
    [/^Oplad om ca\. (.+) dage$/, 'Charge in approx. $1 days'],
    [/^Sidst set (.+)$/, 'Last seen $1'],
    [/^Server oppe: (.+)$/, 'Server uptime: $1'],
    [/^Gemt (.+)$/, 'Saved $1'],
    [/^Planlæg \((\d+)\)$/, 'Schedule ($1)'],
    [/^Per playliste \((\d+)\)$/, 'Per playlist ($1)'],
    [/^Aktiv: (.+)$/, 'Active: $1'],
    [/^Med i "(.+)"$/, 'In "$1"'],
    [/^Øvrige plugins \(ikke i "(.+)"\)$/i, 'Other plugins (not in "$1")'],
    [/^Aktiv tidsplan nu: (.+)$/, (_m, rest) => `Active schedule now: ${translateDaSchedule(rest)}`],
    [/^Næste wake om (\d+)t (\d+)m$/, 'Next wake in $1h $2m'],
    [/^Næste wake om (.+)$/, 'Next wake in $1'],
    [/^Klar til TRMNL OG \((.+)\)! Tryk kort på bagknappen for straks-skift\.$/, (_m, dur) => `Ready for TRMNL OG (${dur.replace(/\b1 time\b/g, '1 hour').replace(/\btimer\b/g, 'hours').replace(/\bdage\b/g, 'days').replace(/\bdag\b/g, 'day')})! Tap the rear button to switch now.`],
    [/^Klar til TRMNL OG! Tryk kort på bagknappen for straks-skift \(ellers skifter den ved næste synk\)\.$/, 'Ready for TRMNL OG! Tap the rear button to switch now (or wait for next sync).'],
    [/^TRMNL OG viser "(.+)" \((.+)\)\.$/, (_m, name, dur) => `TRMNL OG is showing "${name}" (${dur.replace(/\b1 time\b/g, '1 hour').replace(/\btimer\b/g, 'hours').replace(/\bdage\b/g, 'days').replace(/\bdag\b/g, 'day')}).`],
    [/^Åbn (.+)$/, 'Open $1'],
    [/^Brug egen strømprofil for "(.+)"$/, 'Use custom power profile for "$1"'],
    [/^Med nuværende (\d+)% batteri:$/, 'At current $1% battery:'],
    [/^Sparer strøm! \+(\d+)% længere batteritid end 24-timers opdatering\.$/, 'Saving power! +$1% longer battery life than 24-hour polling.'],
    [/^Før: (.+) mAh\/dag \(~(.+) mdr\)$/, 'Before: $1 mAh/day (~$2 mo)'],
    [/^Sammenlignet med generel \((.+)\) hele døgnet uden spænd$/, (_m, d) => `Compared to global (${d.replace(/\b1 time\b/g, '1 hour').replace(/\btimer\b/g, 'hours')}) 24/7 without window`],
    [/^(.+) • spænd (\d{2}:\d{2}–\d{2}:\d{2}) • (\d+)% af ugen \((.+) t\/dag\)$/, (_m, d, win, pct, hrs) => `${d.replace(/\b1 time\b/g, '1 hour').replace(/\btimer\b/g, 'hours')} • window ${win} • ${pct}% of week (${hrs} h/day)`],
    [/^(auto|full|fast|clean) · søvn (\d+)s · (.+)$/, '$1 · sleep $2s · $3'],
    [/^(\d{4}-\d{2}-\d{2}): (\d+) visning\(er\) · Mest: (.+)$/, '$1: $2 display(s) · Top: $3'],
    [/^Optaget! Overlapper med "(.+)" \((.+)\) — konflikt bl\.a\. (.+)\. Vælg .+$/, (_m, pl, sched, at) => `Taken! Overlaps with "${pl}" (${translateDaSchedule(sched)}) — conflict on ${translateDaSchedule(at)}. Choose another time.`],
    [/^Active schedule now: "(.+)" \((.+)\)$/, (_m, pl, sched) => `Active schedule now: "${pl}" (${translateDaSchedule(sched)})`],
    [/^([^:]+): (\d{2}:\d{2}–\d{2}:\d{2}) \((.+)\)$/, (_m, pl, win, sched) => `${pl}: ${win} (${translateDaSchedule(sched)})`],
    [/^Årlig (.+)$/, (_m, rest) => `Annual ${translateDaSchedule(rest)}`],
    [/^((?:(?:Søn|Man|Tir|Ons|Tor|Fre|Lør),?\s*)+) · kl\. (.+)$/, (_m, days, time) => `${translateDaDays(days)} · ${time}`],
    [/^Estimeret helt tom: (.+) · Beregnet ud fra dine aktive strømprofiler\.$/, 'Estimated empty: $1 · Calculated from your active power profiles.'],
    [/^Strømprofil for "(.+)": (.+)$/, 'Power profile for "$1": $2'],
    [/^med (\d+) visninger\.$/, 'with $1 displays.'],
    [/^Sparet (.+) mAh\/dag$/, 'Saved $1 mAh/day'],
    [/^(.+) mAh\/dag$/, '$1 mAh/day'],
    [/^(\d+) plugins$/, '$1 plugins'],
    [/^kl\. (\d+)$/, '$1:00'],
  ];

  // Strictly scoped 2-letter weekday abbreviations (NEVER runs globally so "To" never becomes "Th"!)
  const WEEKDAY_SHORT = { Ma: 'Mo', Ti: 'Tu', On: 'We', To: 'Th', Fr: 'Fr', Lø: 'Sa', Sø: 'Su' };

  function translateDaDays(str) {
    return String(str || '')
      .replace(/\bSøn\b/g, 'Sun')
      .replace(/\bMan\b/g, 'Mon')
      .replace(/\bTir\b/g, 'Tue')
      .replace(/\bOns\b/g, 'Wed')
      .replace(/\bTor\b/g, 'Thu')
      .replace(/\bFre\b/g, 'Fri')
      .replace(/\bLør\b/g, 'Sat');
  }

  function translateDaSchedule(str) {
    return translateDaDays(str)
      .replace(/Årlig/g, 'Annual')
      .replace(/\bkl\.\s*/g, '')
      .replace(/\bjan\b/gi, 'Jan')
      .replace(/\bmaj\b/gi, 'May')
      .replace(/\bokt\b/gi, 'Oct');
  }

  // Never translate user/plugin content, code snippets, or already-translated nodes
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'CODE', 'PRE', 'TEXTAREA']);
  const SKIP_SEL = '.plugin-name, .plugin-desc, .pin-title, .pin-desc, .tl-meta strong, .tp-name';
  const translatedNodes = new WeakMap(); // node -> last translated string written by us
  const translatedAttrs = new WeakMap(); // el -> { attr: lastVal }

  function translateString(str, isWeekdayCell = false) {
    if (!str) return str;
    const trimmed = str.replace(/\s+/g, ' ').trim();
    if (!trimmed) return str;
    let out = isWeekdayCell ? (WEEKDAY_SHORT[trimmed] || EXACT[trimmed]) : EXACT[trimmed];
    if (!out) {
      for (const [re, rep] of PATTERNS) {
        if (re.test(trimmed)) {
          out = trimmed.replace(re, rep);
          break;
        }
      }
    }
    if (!out) return str;
    const lead = str.match(/^\s*/)[0];
    const trail = str.match(/\s*$/)[0];
    return `${lead}${out}${trail}`;
  }

  let translating = false;
  let observer = null;
  let debounceTimer = null;

  function translateTree(root = document.body) {
    if (document.documentElement.dataset.lang !== 'en' || !root || translating) return;
    translating = true;
    try {
      document.title = translateString(document.title, false);

      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          const p = node.parentElement;
          if (!p || SKIP_TAGS.has(p.tagName)) return NodeFilter.FILTER_REJECT;
          if (p.closest && p.closest(SKIP_SEL)) return NodeFilter.FILTER_REJECT;
          if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_SKIP;
          // Idempotency guard: never re-translate a string we literally just wrote!
          if (translatedNodes.get(node) === node.nodeValue) return NodeFilter.FILTER_SKIP;
          return NodeFilter.FILTER_ACCEPT;
        },
      });
      let n;
      while ((n = walker.nextNode())) {
        const isWeekday = Boolean(n.parentElement?.closest?.('.cal-weekdays'));
        const nextVal = translateString(n.nodeValue, isWeekday);
        if (nextVal !== n.nodeValue) {
          n.nodeValue = nextVal;
          translatedNodes.set(n, nextVal);
        }
      }

      // Translate attributes (placeholder, title, aria-label) with idempotency guard
      if (root.querySelectorAll) {
        root.querySelectorAll('[placeholder],[title],[aria-label]').forEach((el) => {
          let cache = translatedAttrs.get(el);
          if (!cache) { cache = {}; translatedAttrs.set(el, cache); }
          for (const attr of ['placeholder', 'title', 'aria-label']) {
            const v = el.getAttribute(attr);
            if (!v || cache[attr] === v) continue;
            const nv = translateString(v, false);
            if (nv !== v) {
              el.setAttribute(attr, nv);
              cache[attr] = nv;
            }
          }
        });
      }
    } finally {
      translating = false;
    }
  }

  window.INKDECK_T = (str) => {
    if (document.documentElement.dataset.lang !== 'en') return str;
    return translateString(str, false);
  };
  window.INKDECK_TRANSLATE_PAGE = () => translateTree(document.body);

  function startObserver() {
    if (observer || !document.body) return;
    // Run synchronously on mutations (ZERO 40ms debounce flash frames!)
    observer = new MutationObserver((records) => {
      if (document.documentElement.dataset.lang !== 'en' || translating) return;
      translating = true;
      try {
        for (const rec of records) {
          if (rec.type === 'characterData' && rec.target) {
            const node = rec.target;
            const p = node.parentElement;
            if (!p || SKIP_TAGS.has(p.tagName) || (p.closest && p.closest(SKIP_SEL))) continue;
            if (!node.nodeValue || !node.nodeValue.trim()) continue;
            if (translatedNodes.get(node) === node.nodeValue) continue;
            const isWd = Boolean(p.closest && p.closest('.cal-weekdays'));
            const nv = translateString(node.nodeValue, isWd);
            if (nv !== node.nodeValue) {
              node.nodeValue = nv;
              translatedNodes.set(node, nv);
            }
          } else if (rec.type === 'childList') {
            for (const added of rec.addedNodes) {
              if (added.nodeType === 1) {
                translating = false;
                translateTree(added);
                translating = true;
              } else if (added.nodeType === 3) {
                const p = added.parentElement;
                if (!p || SKIP_TAGS.has(p.tagName) || (p.closest && p.closest(SKIP_SEL))) continue;
                if (!added.nodeValue || !added.nodeValue.trim()) continue;
                if (translatedNodes.get(added) === added.nodeValue) continue;
                const isWd = Boolean(p.closest && p.closest('.cal-weekdays'));
                const nv = translateString(added.nodeValue, isWd);
                if (nv !== added.nodeValue) {
                  added.nodeValue = nv;
                  translatedNodes.set(added, nv);
                }
              }
            }
          }
        }
      } finally {
        translating = false;
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  function finishReveal() {
    document.documentElement.removeAttribute('data-i18n-pending');
  }

  function init() {
    if (document.documentElement.dataset.lang === 'en') {
      translateTree(document.body);
    }
    finishReveal();
    startObserver();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
