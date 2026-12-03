# Wireframe viewer

Run the React, TypeScript, and Three.js viewer with Node.js 22.12 or newer.

```sh
cd web
npm install
npm run dev
```

The viewer opens with a stepped block in upright isometric view. Select **Open CSV** to load a line list from the reconstruction tool. Use **Show junction labels** to toggle the text over the 3D markers, or **Reset view** to restore the initial isometric camera. The coordinates in the intersection table use the original CSV units. Files are read in the browser.

```csv
component_id,x1,y1,z1,x2,y2,z2,occluded
0,0,0,0,4,0,0,false
0,4,0,0,4,0,3,true
```

The viewer draws `true` segments in red and `false` segments in black. The optional final column accepts `occluded`, `oculded`, or `occulded` as its header. CSV files that omit it render all segments in black.

Enable **Shade closed faces** to fill planar regions bounded by connected segments in the same component. Fills are translucent and use red, green, or blue for the X, Y, or Z direction of the face normal. Slanted faces use the color of the closest axis.

This example produces one junction at `(4, 0, 0)`. Shared endpoints, T-junctions, and interior crossings are grouped within each component using a tolerance of one millionth of that component's bounding-box diagonal. For collinear overlaps, the ends of the overlap are labeled. Segments use their supplied coordinates, so independently anchored components may appear superimposed.

Run `npm run build` to type-check and build the static app into `dist/`.
