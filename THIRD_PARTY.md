# Credits and third-party notices

This independent Mac planner grew out of [OpenAI’s Trips showcase](https://developers.openai.com/showcase/trips). The original hosted calendar and Worker are outside this distribution. OpenAI, Apple and the travel services listed here do not publish or endorse this app.

## Software

The [bundled notices](explorer/NOTICES.txt) include the license texts for the interface dependencies. The [UI lockfile](explorer/ui/package-lock.json) pins the dependency tree and package integrity hashes.

| Component | Use | Notice |
| --- | --- | --- |
| React, React DOM and Scheduler | Interface | MIT |
| Phosphor Icons | Icons | MIT |
| Inter, distributed through Fontsource | Typeface | SIL Open Font License 1.1 |
| topojson-client and world-atlas | Boundary geometry | ISC |
| [Node.js](https://nodejs.org/) | Local service | `Node-LICENSE.txt` in the app |
| [Sparkle](https://sparkle-project.org/) | Mac update checks and installation | `Sparkle-LICENSE.txt` in the app |

To inspect the distributed licenses, choose **Show Package Contents** on Trips.app in Finder, then open **Contents → Resources**. The build copies the license files from the exact Node.js and Sparkle distributions it packages, including notices for their embedded components. Keep those files and `NOTICES.txt` with any redistributed build.

## Earth and destination images

- **Day and clouds** — [Solar System Scope](https://www.solarsystemscope.com/textures/), based on NASA data and licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Trips uses a reduced-resolution cloud texture, projects the images onto the globe and adds lighting, colour, motion and borders.
- **Night** — [NASA Earth Observatory, Black Marble 2016](https://science.nasa.gov/svs/black-marble-2016/). The image credit and data source are in [the bundled notices](explorer/NOTICES.txt).
- **Boundaries** — [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) public-domain data through world-atlas. The globe is for travel planning. Its borders are approximate.
- **Photographs** — The [image catalogue](explorer/ui/images.json) links to the Bangkok, Athens, Hanoi, Mahé, Tokyo and Paris photographs used in the sample screens. Credits include [Haley Hong](https://unsplash.com/photos/wat-arun-temple-illuminated-at-sunset-with-colorful-sky-MKVGJ4d3E6c), [Constantinos Kollias](https://unsplash.com/photos/acropolis-of-athens-at-golden-hour-yqBvJJ8jGBQ), [Vitalii Ustymenko](https://unsplash.com/photos/rock-formation-on-seashore-dCNgsF2XZI8) and the [Hanoi Train Street photographer](https://unsplash.com/photos/a-train-traveling-down-train-tracks-next-to-a-crowd-of-people-EKFPwbPkDec). These images are used under the [Unsplash License](https://unsplash.com/license). Sample plans and prices are fictional.

## Services

Apple Maps imagery and directions, Wikimedia Commons photos, ChatGPT research and [supplier searches](explorer/PROVIDERS.md) are requested at runtime. Their individual terms and permissions apply. Check the photo credit in Trips for the source and license of a Wikimedia image before sharing it.
