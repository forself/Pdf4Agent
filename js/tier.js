// The deployment tier for this copy of the interface. See api/deployment-profile.js.
import {resolveProfile} from '../api/tiers.js';
import {deploymentProfile} from '../api/deployment-profile.js';

export const tier = resolveProfile(deploymentProfile);
export const hasModule = name => tier.modules.includes(name);
if (globalThis.document?.documentElement) document.documentElement.dataset.tier = String(tier.tier);
