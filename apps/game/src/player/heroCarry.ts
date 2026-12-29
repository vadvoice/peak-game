/**
 * What a heavy carry asks of the hero: the pose the hands and legs play, and the drive while
 * gripping. Types only, so the hero animation layer does not depend on any scene module.
 */

// The pose and drive types live in @peak/sim (cannon rules); re-exported for the hero animation layer.
export type { CannonPose, HeroDrive } from '@peak/sim';
