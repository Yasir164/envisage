/* Every concept, in the order the home page shows them.
 *
 * To add one: copy a concept file, change it, then import it and list it here. The chip, the search,
 * the link and the panel all follow from this list.
 *
 * A concept has:
 *   id, name, aliases          its link (#id), its title, and the words that find it in search
 *   lede, formula, steps,      what the panel says; note, hint and energyLabels are optional
 *   readoutDefs, controls      an action's run(c) is given the copy to act on; both: true keeps it side by side
 *   roles                      [name, share of the dots]: what the swarm is made of; shares add up to 1
 *   params                     the values the controls change
 *   init()                     start from the beginning
 *   update(dt)                 move the model forward by dt seconds
 *   frame(t)                   once per frame: work out sizes and positions on screen
 *   place(p, t)                once per dot: set its target (tx, ty, ta angle), opacity tw, glow tg, stiffness k
 *   phase(), seek(i)           which of the four steps is happening now; jump to step i
 *   readouts()                 the live numbers and the sentence under the formula
 *   compare                    the two settings to start with side by side (see compare.js)
 *   predict                    the question asked first, and the experiment that answers it (see predict.js)
 * Optional: hitTest(x, y) and drag(x, y) to make something draggable, and resized(before) to react when
 * the Dots slider changes the size of the swarm.
 */
import { pendulum } from './pendulum.js';
import { orbit } from './orbit.js';
import { wave } from './wave.js';
import { spring } from './spring.js';
import { projectile } from './projectile.js';
import { entropy } from './entropy.js';
import { equilibrium } from './equilibrium.js';
import { mitosis } from './mitosis.js';

export const CONCEPTS = [pendulum, orbit, wave, spring, projectile, entropy, equilibrium, mitosis];
