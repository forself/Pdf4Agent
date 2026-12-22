/** Deployment profile, owned by whoever publishes this copy (not request data).
 *  tier 1: core tools only. 2: + optional model packs. 3: + workflow pipelines.
 *  4 and 5 need a server and are reserved; their modules are not built yet.
 *  Change it with `node scripts/set-tier.mjs <tier>`, which also refreshes the
 *  privacy pins and the offline manifest. */
export const deploymentProfile = Object.freeze({ tier: 3 });
