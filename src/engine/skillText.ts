import type { CardSkill, SkillTarget, SkillTrigger } from './types';

export type SkillLanguage = 'EN' | 'REO_RUA' | 'TE_REO' | 'MI';

function isTeReo(language?: SkillLanguage): boolean {
  return language === 'TE_REO' || language === 'MI';
}

export function formatSkillTrigger(
  trigger: SkillTrigger,
  language: SkillLanguage = 'EN'
): string {
  if (isTeReo(language)) {
    switch (trigger) {
      case 'ON_DEPLOY':
        return 'I te Whakanoho';
      case 'TURN_START':
        return 'Tīmatanga Hurihanga';
      case 'ON_ATTACK':
        return 'I te Kākiri';
      case 'ON_DEATH':
        return 'I te Mate';
      case 'ROUND_END':
        return 'Mutunga Rauna';
      case 'PASSIVE':
        return 'Pūmau';
    }
  }
  switch (trigger) {
    case 'ON_DEPLOY':
      return 'On Deploy';
    case 'TURN_START':
      return 'Turn Start';
    case 'ON_ATTACK':
      return 'On Attack';
    case 'ON_DEATH':
      return 'On Death';
    case 'ROUND_END':
      return 'Round End';
    case 'PASSIVE':
      return 'Passive';
  }
}

function triggerPrefix(trigger: SkillTrigger): string {
  switch (trigger) {
    case 'ON_DEPLOY':
      return 'On deploy, ';
    case 'TURN_START':
      return 'At turn start, ';
    case 'ON_ATTACK':
      return 'On attack, ';
    case 'ON_DEATH':
      return 'On death, ';
    case 'ROUND_END':
      return 'At round end, ';
    case 'PASSIVE':
      return 'Passive: ';
  }
}

function targetPhrase(target: SkillTarget, possessive = false): string {
  switch (target) {
    case 'SELF':
      return possessive ? 'its own' : 'itself';
    case 'ADJACENT_ALLIES':
      return possessive ? 'adjacent allies’' : 'adjacent allies';
    case 'ALL_ALLIES':
      return possessive ? 'all allies’' : 'all allies';
    case 'LOWEST_HP_ALLY':
      return possessive ? 'the lowest-HP ally’s' : 'the lowest-HP ally';
    case 'RANDOM_HAND_ALLY':
      return possessive ? 'a random ally in your Hand’s' : 'a random ally in your Hand';
    case 'FRIENDLY_HERO':
      return possessive ? 'your Hero’s' : 'your Hero';
    case 'LANE_ENEMY':
      return possessive ? 'the opposing enemy’s' : 'the opposing enemy';
    case 'ALL_ENEMIES':
      return possessive ? 'all enemies’' : 'all enemies';
    case 'LOWEST_HP_ENEMY':
      return possessive ? 'the lowest-HP enemy’s' : 'the lowest-HP enemy';
    case 'ENEMY_HERO':
      return possessive ? 'the enemy Hero’s' : 'the enemy Hero';
    case 'FRIENDLY_GRAVEYARD':
      return 'your Graveyard';
    case 'ENEMY_GRAVEYARD':
      return 'the enemy Graveyard';
  }
}

function formatSentenceBody(skill: CardSkill): string {
  const v = skill.value;
  const tgt = targetPhrase(skill.target);
  const tgtPoss = targetPhrase(skill.target, true);
  const nameLower = skill.name.toLowerCase();

  switch (skill.effectType) {
    case 'BARRIER':
      if (nameLower.includes('overheal')) {
        return `converts ${v}% of excess healing on ${tgt} into a protective Root Barrier.`;
      }
      if (skill.target === 'SELF') {
        return `gains a ${v}-HP Root Barrier.`;
      }
      return `grants ${tgt} a ${v}-HP Root Barrier.`;
    case 'HEAL':
      return `restores ${v} HP to ${tgt}.`;
    case 'HASTEN':
      if (skill.target === 'SELF') {
        return `reduces its own starting Wait Timer by ${v}.`;
      }
      return `reduces ${tgtPoss} Wait Timer by ${v}.`;
    case 'DELAY':
      if (skill.target === 'ENEMY_HERO') {
        return `increases a random card in the enemy Hand’s Wait Timer by ${v}.`;
      }
      return `increases ${tgtPoss} Wait Timer by ${v}.`;
    case 'CLEANSE':
      if (nameLower.includes('strip')) {
        return `strips ${v} active buff${v === 1 ? '' : 's'} or Barrier from ${tgt}.`;
      }
      return `cleanses active Mākutu and Blight from ${tgt}.`;
    case 'BUFF':
      if (nameLower.includes('tipua')) {
        return `aligns with your dominant Atua Whakapapa and awakens that Atua’s signature form.`;
      }
      if (nameLower.includes('whakapapa shift')) {
        return `shifts to match your active Hero’s Whakapapa form when your Hero fires a skill.`;
      }
      if (nameLower.includes('soul reaper')) {
        return `gains +${v} ATK whenever an opposing unit falls.`;
      }
      if (nameLower.includes('bloodlust')) {
        return `gains +${v} ATK after defeating an enemy.`;
      }
      if (nameLower.includes('battle rush')) {
        return `gains +${v} ATK on its first strike after deploying.`;
      }
      if (nameLower.includes('eye of the storm')) {
        return `gains +${v} bonus ATK while 4 or more matching-Atua allies stand on the board.`;
      }
      if (nameLower.includes('rangatira')) {
        return `empowers its attacks and strengthens allied momentum (+${v} ATK).`;
      }
      if (skill.target === 'SELF') {
        return `gains +${v} ATK.`;
      }
      return `grants ${tgt} +${v} ATK.`;
    case 'STONESKIN':
      if (nameLower.includes('moana shield')) {
        return `caps incoming single-hit damage at ${v}.`;
      }
      return `reduces incoming physical damage by ${v}.`;
    case 'BLIGHT':
      return `inflicts Blight on ${tgt}, dealing ${v} damage at round end.`;
    case 'MANA_GAIN':
      return `grants ${tgt} +${v} Mana.`;
    case 'MAKUTU_BACKLASH':
      return `inflicts Mākutu: Backlash on ${tgt}, dealing ${v} curse damage before they attack.`;
    case 'MAKUTU_SEAL':
      return `inflicts Mākutu: Silence on ${tgt}, disabling their skills.`;
    case 'MAKUTU_LOCKED_LANE':
      return `locks ${tgt}’s lane with Mākutu, preventing enemy deployment there.`;
    case 'DRAIN':
      return `drains ${v} HP from ${tgt}, bypassing Barriers and healing itself.`;
    case 'REVIVE':
      if (nameLower.includes('tidal cycle')) {
        return `returns to the bottom of your Deck once per match and draws 1 card.`;
      }
      return `resurrects from your Graveyard once per match.`;
    case 'GRAVEYARD_SEAL':
      return `seals ${tgt}, blocking all enemy resurrections while active.`;
    case 'DISPOSAL':
      return `permanently exiles defeated enemies instead of sending them to the Graveyard.`;
    case 'EXILE_GRAVEYARD':
      return `permanently exiles ${v} card${v === 1 ? '' : 's'} from ${tgt}.`;
    case 'SEND_TO_DECK_TOP':
      return `returns ${tgt} to the top of its owner’s Deck, resetting buffs and statuses.`;
    case 'SEND_TO_DECK_BOTTOM':
      return `returns ${tgt} to the bottom of its owner’s Deck, resetting buffs and statuses.`;
    case 'DISCARD_CARD':
      return `forces ${tgt} to discard ${v} card${v === 1 ? '' : 's'} from Hand into the Graveyard.`;
    case 'DODGE':
      return `gains a ${v}% chance to dodge incoming physical attacks (up to 70%).`;
    case 'TIDE_SHIFT':
      return `shifts ${tgt} sideways along the battlefield lanes.`;
    case 'FREEZE':
      return `freezes ${tgt}, delaying their next attack.`;
    case 'PARALYZE':
      return `paralyzes ${tgt}, halting their next attack.`;
    case 'PIERCE':
      if (nameLower.includes('matau')) {
        return `hooks the strongest enemy forward and strikes through Barriers for ${v} damage.`;
      }
      return `strikes through Barriers and Stoneskin, dealing ${v} piercing damage to ${tgt}.`;
    case 'SWEEP':
      if (nameLower.includes('chain lightning')) {
        return `arcs lightning across ${tgt} for ${v} storm damage.`;
      }
      if (nameLower.includes('cleave')) {
        return `cleaves adjacent enemies for ${v} splash damage.`;
      }
      return `deals ${v} sweeping damage to ${tgt}.`;
    case 'COUNTER':
      return `retaliates against attackers for ${v} physical damage.`;
    case 'IMMUNITY':
      if (nameLower.includes('anchor') || nameLower.includes('punga')) {
        return `cannot be shifted, delayed, or displaced from its lane.`;
      }
      return `gains immunity to Mākutu, Silence, and forced displacement.`;
    case 'TERRAIN_OVERRIDE':
      return `overrides the opposing lane half with its own Atua terrain.`;
    case 'DAMAGE':
      if (nameLower.includes('tempest backlash')) {
        return `deals ${v} storm damage to attackers and nearby enemies when struck.`;
      }
      if (nameLower.includes('sky strike')) {
        return `bypasses blockers to deal ${v} storm damage directly to the enemy Hero.`;
      }
      if (nameLower.includes('hero slayer')) {
        return `deals +${v} bonus damage when striking the enemy Hero directly.`;
      }
      if (nameLower.includes('ambush')) {
        return `strikes ${tgt} for ${v} damage (doubled on Surging Tide terrain).`;
      }
      if (nameLower.includes('execute')) {
        return `deals ${v} lethal bonus damage to heavily wounded enemies.`;
      }
      if (nameLower.includes('shatter')) {
        return `shatters active Barriers and deals ${v} bonus damage to ${tgt}.`;
      }
      return `deals ${v} damage to ${tgt}.`;
    default:
      return `applies its signature effect (${v}) to ${tgt}.`;
  }
}

/**
 * Formats any CardSkill into a clean, player-friendly sentence with zero raw internal enum tokens.
 */
export function formatSkillDescription(
  skill: CardSkill,
  language: SkillLanguage = 'EN'
): string {
  if (isTeReo(language) && skill.reoDescription?.trim()) {
    return skill.reoDescription.trim();
  }
  if (skill.description?.trim()) {
    return skill.description.trim();
  }

  const prefix = triggerPrefix(skill.trigger);
  const body = formatSentenceBody(skill);
  if (prefix === 'Passive: ') {
    return `${prefix}${body.charAt(0).toUpperCase()}${body.slice(1)}`;
  }
  return `${prefix}${body}`;
}
