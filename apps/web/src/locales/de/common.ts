// German messages, keyed by their English text. See lib/i18n.ts.
// Shell, settings, and words used all over the app.
const messages: Record<string, string> = {
  'Font size presets': 'Voreingestellte Schriftgrößen',
  'System': 'Systemschrift',
  'Profile photo': 'Profilbild',
  'Upload photo': 'Bild hochladen',
  'Change photo': 'Bild ändern',
  'Remove photo': 'Bild entfernen',
  'Choose a PNG, JPEG or WebP up to 10 MB.': 'Wähle eine PNG-, JPEG- oder WebP-Datei mit maximal 10 MB.',
  'Clone, pull and push projects using a personal access token.': 'Projekte mit einem persönlichen Zugriffstoken klonen, abrufen und übertragen.',
  'Active tokens · {count}': 'Aktive Token · {count}',
  'Manage tokens': 'Token verwalten',
  'Unavailable': 'Nicht verfügbar',
  'Import libraries as .bib files and refresh them in your projects.': 'Bibliotheken als .bib-Dateien importieren und in Projekten aktualisieren.',
  'Not connected': 'Nicht verbunden',
  'AI management': 'KI-Verwaltung',

  // Shell
  'Shared with me': 'Mit mir geteilt',
  Workspace: 'Arbeitsbereich',
  Settings: 'Einstellungen',
  'New project': 'Neues Projekt',
  Member: 'Mitglied',
  'Sign out': 'Abmelden',
  Theme: 'Design',
  Language: 'Sprache',
  Light: 'Hell',
  Dark: 'Dunkel',
  Forest: 'Wald',
  Moss: 'Moos',
  Lavender: 'Lavendel',
  Plum: 'Pflaume',
  'Toggle Sidebar': 'Seitenleiste ein-/ausblenden',
  More: 'Mehr',
  Loading: 'Wird geladen',

  // Settings navigation
  Personal: 'Persönlich',
  Administration: 'Verwaltung',
  Users: 'Benutzer',
  Account: 'Konto',
  Appearance: 'Darstellung',
  Overview: 'Übersicht',
  Invitations: 'Einladungen',
  'AI agent': 'KI-Agent',

  // Appearance

  // Account
  Profile: 'Profil',
  Name: 'Name',
  'Avatar colour': 'Avatarfarbe',
  Email: 'E-Mail',
  Save: 'Speichern',
  'Name updated': 'Name aktualisiert',
  Password: 'Passwort',
  'Current password': 'Aktuelles Passwort',
  'New password': 'Neues Passwort',
  // Password rules and strength (components/auth/PasswordStrength.tsx)
  '8 or more characters': 'Mindestens 8 Zeichen',
  'An uppercase letter': 'Ein Großbuchstabe',
  'A lowercase letter': 'Ein Kleinbuchstabe',
  'A number': 'Eine Ziffer',
  Weak: 'Schwach',
  Fair: 'Mittel',
  Good: 'Gut',
  Strong: 'Stark',
  'Confirm password': 'Passwort bestätigen',
  'Sign out on my other devices': 'Auf meinen anderen Geräten abmelden',
  'Change password': 'Passwort ändern',
  'Password changed': 'Passwort geändert',
  'Password changed. Other devices were signed out.': 'Passwort geändert. Andere Geräte wurden abgemeldet.',
}

export default messages
