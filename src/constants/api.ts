export const GOOGLE_OAUTH_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
export const GOOGLE_OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token'
export const GOOGLE_OAUTH_USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo'

/** The Scriptable Home Screen widget script, served from public/ by the app's own origin */
// `?v=2` gets past the copy that service workers from before Dec 2026 cached
export const WIDGET_SCRIPT_PATH = '/widgets/finnote-scriptable.js?v=2'
/** The widget with the homepage's content. The API answers only the app's owner */
export const WIDGET_HOME_SCRIPT_PATH = '/widgets/finnote-home.js'
export const SCRIPTABLE_APP_URL = 'https://apps.apple.com/app/scriptable/id1405459188'
