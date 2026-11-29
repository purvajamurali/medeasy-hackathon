/**
 * Supported languages. To add a language: enable it here, add templates in
 * services/messages.js and UI strings in client/src/i18n/patient.js.
 */
module.exports = [
  { code: 'en', name: 'English', native: 'English', speech: 'en-IN', enabled: true },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी', speech: 'hi-IN', enabled: true },
  { code: 'ta', name: 'Tamil', native: 'தமிழ்', speech: 'ta-IN', enabled: true },
  { code: 'mr', name: 'Marathi', native: 'मराठी', speech: 'mr-IN', enabled: false },
  { code: 'kn', name: 'Kannada', native: 'ಕನ್ನಡ', speech: 'kn-IN', enabled: false },
  { code: 'te', name: 'Telugu', native: 'తెలుగు', speech: 'te-IN', enabled: false },
];
