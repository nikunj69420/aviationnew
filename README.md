# AviationSpot360: the 3D ground school

The site at https://nikunj69420.github.io/aviationnew/ : a fly-in over an airport and its town, down to the ground
school, across the road and in through its doors, with a page for each room.

A static site: open `index.html` through any web server (three.js and GSAP come from CDNs). Add `?debug` for the
debugging panel.

- `main.js`: the airport, the roads, the town's layout, the camera's path
- `academy.js`: the school building and its rooms; `pages.js`: the room pages
- `city.js`, `town.js`, `outskirts.js`, `terrain.js`, `streets.js`: the town, the country and the ground
- `models/`, `tex/`, `textures/`, `assets/`, `impostors/`: models and textures (credits in `models/CREDITS.md` and
  `tex/CREDITS.md`)
- `data/city_map.json`: streets from OpenStreetMap (© OpenStreetMap contributors)
- `photos/`: photographs for the room pages (see `photos/README.md`)

Built from the working copy in `aviationspot/newwebsite`.
