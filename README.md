# Envisage

See how things move. Search for a concept, and a swarm of particles turns into a working picture of it, with a plain-language explanation alongside.

Each concept starts with a question. You make a guess, the swarm runs the experiment, and the panel shows what it measured.

**[Try it live](https://yasir164.github.io/envisage/)**

![The home page: a sphere of small dashes around a glowing core, above a search bar](docs/home.jpg)

## Concepts

| Concept | What it shows |
|---|---|
| [Pendulum](https://yasir164.github.io/envisage/#pendulum) | Height turning into speed and back |
| [Orbit](https://yasir164.github.io/envisage/#orbit) | Why a planet speeds up near its star |
| [Wave](https://yasir164.github.io/envisage/#wave) | How a wave travels while the rope stays put |
| [Spring](https://yasir164.github.io/envisage/#spring) | What stiffness and mass do to a bounce |
| [Projectile](https://yasir164.github.io/envisage/#projectile) | Sideways and up-down motion, separately |
| [Entropy](https://yasir164.github.io/envisage/#entropy) | Why a gas spreads out and doesn't gather again |
| [Equilibrium](https://yasir164.github.io/envisage/#equilibrium) | A reaction running both ways until it balances |
| [Cell division](https://yasir164.github.io/envisage/#mitosis) | One cell becoming two, four, then eight |

Cell division is a scripted timeline. The other seven are calculated from the real equations, so changing a slider changes the result.

| | |
|---|---|
| ![Orbit in the Space theme, drawn with asteroids](docs/orbit.jpg) | ![Cell division in the Silver theme, with glowing chromosomes being pulled apart](docs/cell-division.jpg) |

## Things to try

- Guess before you look: each concept asks its question the first time you open it. Press **Guess** or **Ask me again** to repeat it.
- Press **Side by side** to split the swarm in two, like a pendulum on the Moon next to one on Earth, then change either side.
- Click a step under "How it works" to pause the motion at that moment.
- Drag the pendulum bob, the spring's mass or the projectile launcher.
- In Entropy, let the gas spread, then press **Reverse every molecule**.
- Switch between the **Silver** and **Space** themes.
- Turn up **Dots** for a swarm of up to 8,000 particles.

## Run it on your computer

There is nothing to install or build. With Python available:

```
git clone https://github.com/Yasir164/envisage.git
cd envisage
python -m http.server 5173
```

Then open http://localhost:5173.

Tested in Chrome. Other modern browsers should work too, but the panel's bending-glass effect needs a Chromium browser such as Chrome or Edge; others show a plain blur.

## How it works

It is plain HTML, CSS and JavaScript, with no libraries.

| File | Job |
|---|---|
| `index.html` | The page itself |
| `styles.css` | Layout and the two themes |
| `app.js` | Runs the swarm, the search and the panel |
| `concepts/` | One file per concept, plus `index.js`, which lists them |
| `shared.js` | Helpers and settings the concepts and `app.js` both use |
| `predict.js` | Asks the question first, runs the experiment, and shows the result |
| `compare.js` | Side by side: runs two copies of a concept with different settings |
| `render.js` | Draws the swarm on the graphics card with WebGL 2 |
| `glass.js` | The liquid glass panel |

Every particle has a role, such as "part of the pendulum's rod". On each frame, the current concept says where each role belongs, and every particle chases its spot on a spring. Switching concepts only hands out new roles, so the swarm reshapes itself.

To add a concept, copy a file in `concepts/`, change it, and add it to the list in [`concepts/index.js`](concepts/index.js). The notes at the top of that file explain each part. The button, the search and the panel follow on their own.
