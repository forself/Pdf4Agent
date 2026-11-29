/** Deployment policy, owned by the static-site operator (not request data). */
export const hostPolicy = Object.freeze({
  // Empty means any HTTP(S) parent may embed its own isolated processing frame.
  // Put exact origins here to limit embedding, e.g. ['https://your-site.example'].
  allowedParentOrigins: [],
  // Still requires allowNetwork:true on the client and cross-origin isolation.
  allowProviderNetwork: true,
});
