import type { SpriteDef } from "./pixel";
import { FORGEBOT } from "./creatures/forgebot";
import { BEAVERBUILD } from "./creatures/beaverbuild";
import { SOLO } from "./creatures/solo";
import { CLONEWISP } from "./creatures/clonewisp";
import { AXOLINK } from "./creatures/axolink";
import { BRIDGEBACK } from "./creatures/bridgeback";
import { FRACTREE } from "./creatures/fractree";
import { SHELLCRAB } from "./creatures/shellcrab";
import { FACADEON } from "./creatures/facadeon";
import { FLYTILE } from "./creatures/flytile";
import { PROXIFOX } from "./creatures/proxifox";
import { CHAMELSTRAT } from "./creatures/chamelstrat";
import { OWLSERVER } from "./creatures/owlserver";
import { COMMANDANT } from "./creatures/commandant";
import { SHAPESHIFT } from "./creatures/shapeshift";
import { TEMPLAR } from "./creatures/templar";
import { INCHWORM } from "./creatures/inchworm";
import { ANTCHAIN } from "./creatures/antchain";
import { MEDIOWL } from "./creatures/mediowl";
import { MEMENTORTOISE } from "./creatures/mementortoise";
import { VISITORB } from "./creatures/visitorb";

/** Patternling sprites by roster id. A module of its own so pages can load them lazily, without the trainers and bosses. */
export const PATTERNLING_SPRITES: Readonly<Record<string, SpriteDef>> = {
  forgebot: FORGEBOT,
  beaverbuild: BEAVERBUILD,
  solo: SOLO,
  clonewisp: CLONEWISP,
  axolink: AXOLINK,
  bridgeback: BRIDGEBACK,
  fractree: FRACTREE,
  shellcrab: SHELLCRAB,
  facadeon: FACADEON,
  flytile: FLYTILE,
  proxifox: PROXIFOX,
  chamelstrat: CHAMELSTRAT,
  owlserver: OWLSERVER,
  commandant: COMMANDANT,
  shapeshift: SHAPESHIFT,
  templar: TEMPLAR,
  inchworm: INCHWORM,
  antchain: ANTCHAIN,
  mediowl: MEDIOWL,
  mementortoise: MEMENTORTOISE,
  visitorb: VISITORB,
};
