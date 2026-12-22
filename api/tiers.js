/** Product tiers. One codebase; a deployment profile chooses the tier.
 *  Pure data and checks, no DOM or Node APIs, so the browser, the API runtime,
 *  the MCP server and the build scripts all share the same rules. */

// Modules, in tier order. A tier contains its own module and every lower one.
export const MODULES = Object.freeze(['core', 'packs', 'pipeline', 'library', 'review']);
export const TIERS = Object.freeze({
  1: Object.freeze(['core']),
  2: Object.freeze(['core', 'packs']),
  3: Object.freeze(['core', 'packs', 'pipeline']),
  4: Object.freeze(['core', 'packs', 'pipeline', 'library']),
  5: Object.freeze(['core', 'packs', 'pipeline', 'library', 'review']),
});
// Tier 3 is everything that runs without a server, which is what every
// static build shipped before tiers existed.
export const DEFAULT_TIER = 3;

// Release paths owned by server modules. A build below the owning tier
// contains none of these files, so the upload code is absent, not hidden.
export const MODULE_PATHS = Object.freeze({
  library: Object.freeze(['modules/library/']),
  review: Object.freeze(['modules/review/']),
});

export class TierError extends Error {
  constructor(message, details) { super(message); this.name = 'TierError'; this.code = 'TIER_UNAVAILABLE'; if (details) this.details = details; }
}

export function resolveProfile(profile = {}) {
  const tier = profile.tier ?? DEFAULT_TIER;
  if (!Number.isInteger(tier) || !Object.hasOwn(TIERS, tier)) {
    const error = new Error('Deployment tier must be an integer from 1 to 5.'); error.code = 'PROFILE_INVALID'; throw error;
  }
  return Object.freeze({ tier, modules: TIERS[tier] });
}

/** Static requirements published in the catalog for each tool or operation. */
export function catalogRequirements(id) {
  if (id === 'workflow') return {requires: ['pipeline']};
  if (id === 'translate') return {requires: ['packs']};
  if (id === 'ocr') return {requires: ['core'], modeModules: {handwriting: ['packs'], glm: ['packs']}};
  if (id === 'scan') return {requires: ['core'], optionModules: {uvdocPack: ['packs']}};
  return {requires: ['core']};
}

const ocrPackModes = ['handwriting', 'glm'];
/** Modules one request needs: the entry's own plus those its options select. */
export function requestModules(entry, options = {}) {
  const needed = new Set(entry?.requires || ['core']);
  const mode = entry?.modeRequirements?.[options?.ocrMode];
  for (const name of mode?.requires || []) needed.add(name);
  for (const [option, modules] of Object.entries(entry?.optionRequirements || {})) {
    if (options?.[option] !== undefined && options[option] !== null) modules.forEach(name => needed.add(name));
  }
  if (entry?.id === 'workflow') {
    const steps = Array.isArray(options?.plan?.steps) ? options.plan.steps : [];
    if (steps.some(step => step?.type === 'ocr' && ocrPackModes.includes(step.ocrMode))) needed.add('packs');
  }
  return MODULES.filter(name => needed.has(name));
}

export const available = (profile, entry) => (entry?.requires || ['core']).every(name => profile.modules.includes(name));

export function assertRequest(profile, entry, options) {
  const missing = requestModules(entry, options).filter(name => !profile.modules.includes(name));
  if (missing.length) {
    throw new TierError('This deployment is tier ' + profile.tier + '; ' + (entry?.id || 'this request') +
      ' with these options needs the ' + missing.join(', ') + ' module.', {tier: profile.tier, missing});
  }
}

// Option fields that carry a model pack. Without the packs module they are
// dropped from the published schema, together with the modes that need them.
const packFields = ['handwritingPack', 'glmPack', 'uvdocPack', 'translationPack', 'dictionaryFile'];
function trimSchema(schema, allowedModes, packs) {
  if (!schema?.properties) return schema;
  const properties = {...schema.properties};
  if (properties.ocrMode?.enum && allowedModes) properties.ocrMode = {...properties.ocrMode, enum: properties.ocrMode.enum.filter(mode => allowedModes.includes(mode))};
  if (!packs) for (const field of packFields) delete properties[field];
  return {...schema, properties};
}

/** Return a copy of a catalog that lists only what the profile offers. */
export function catalogFor(catalog, profile) {
  const has = name => profile.modules.includes(name);
  const keep = entry => available(profile, entry);
  const trim = entry => {
    let result = entry;
    if (entry.modeRequirements) {
      const modes = Object.fromEntries(Object.entries(entry.modeRequirements).filter(([, value]) => (value.requires || []).every(has)));
      result = {...result, modeRequirements: modes};
    }
    const allowedModes = result.modeRequirements && entry.id === 'ocr' ? Object.keys(result.modeRequirements) : null;
    const optionsSchema = trimSchema(result.optionsSchema, allowedModes, has('packs'));
    const inputSchema = result.inputSchema?.properties?.options
      ? {...result.inputSchema, properties: {...result.inputSchema.properties, options: trimSchema(result.inputSchema.properties.options, allowedModes, has('packs'))}}
      : result.inputSchema;
    const optionRequirements = result.optionRequirements && Object.fromEntries(Object.entries(result.optionRequirements).filter(([, modules]) => modules.every(has)));
    return {...result, optionsSchema, inputSchema, ...(optionRequirements ? {optionRequirements} : {})};
  };
  return {...catalog, profile: {tier: profile.tier, modules: [...profile.modules]},
    tools: catalog.tools.filter(keep).map(trim), operations: catalog.operations.filter(keep).map(trim)};
}

/** True when a release path belongs to a module the profile does not include. */
export function excludedPath(relative, profile) {
  const name = String(relative).replace(/\\/g, '/').replace(/^\.\//, '');
  return Object.entries(MODULE_PATHS).some(([module, prefixes]) =>
    !profile.modules.includes(module) && prefixes.some(prefix => name === prefix.slice(0, -1) || name.startsWith(prefix)));
}
