// Copy to firebase-config.js and fill in from the Firebase console
// (Project settings > Your apps > Web app). These values are public
// identifiers, not secrets. Never commit an App Check debug token.
export default {
  firebase: {
    apiKey: '',
    authDomain: '',
    projectId: '',
    storageBucket: '',
    messagingSenderId: '',
    appId: '',
  },
  // App Check: fill ONE of these (Enterprise preferred; v3 needs no billing).
  recaptchaEnterpriseSiteKey: '',
  recaptchaV3SiteKey: '',
  // For local demos only: true prints a debug token in the console that you
  // register in Firebase console > App Check > Manage debug tokens.
  appCheckDebug: false,
};
