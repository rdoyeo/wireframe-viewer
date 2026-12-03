import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { findFaces, type Junction, type Segment } from './wireframe';

const faceColors = [0xe04b4b, 0x29945b, 0x327bd6]; // X, Y, Z normals

interface Props {
  segments: Segment[];
  junctions: Junction[];
}

export function Viewer({ segments, junctions }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const resetView = useRef<() => void>(() => {});
  const setFaceVisibility = useRef<(visible: boolean) => void>(() => {});
  const [error, setError] = useState('');
  const [showLabels, setShowLabels] = useState(true);
  const [showFaces, setShowFaces] = useState(false);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setError('The 3D view requires a browser with WebGL 2 support.');
      return;
    }
    setError('');

    const scene = new THREE.Scene();
    const points = segments.flatMap(({ start, end }) => [start, end]);
    const box = new THREE.Box3().setFromPoints(points);
    const center = box.getCenter(new THREE.Vector3());
    const radius = box.getSize(new THREE.Vector3()).length() / 2;
    // Map the drawing's X and Y convention into the render scene.
    const local = (point: THREE.Vector3) => new THREE.Vector3(
      point.y - center.y, point.x - center.x, point.z - center.z,
    ).divideScalar(radius);
    const lineGeometry = new THREE.BufferGeometry().setFromPoints(points.map(local));
    const colors = segments.flatMap(({ occluded }) => {
      const red = occluded ? 1 : 0;
      return [red, 0, 0, red, 0, 0];
    });
    lineGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const lineMaterial = new THREE.LineBasicMaterial({ vertexColors: true });
    scene.add(new THREE.LineSegments(lineGeometry, lineMaterial));

    const markerGeometry = new THREE.BufferGeometry().setFromPoints(
      junctions.map(({ position }) => local(position)),
    );
    const markerMaterial = new THREE.PointsMaterial({
      color: 0x9a4b00, size: 6, sizeAttenuation: false,
    });
    scene.add(new THREE.Points(markerGeometry, markerMaterial));
    for (const [index, junction] of junctions.entries()) {
      const label = document.createElement('span');
      label.className = 'junction';
      label.textContent = `J${index + 1}`;
      const object = new CSS2DObject(label);
      object.position.copy(local(junction.position));
      object.center.set(-0.2, 1.15);
      scene.add(object);
    }

    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.001, 100);
    camera.up.set(0, 0, 1);
    // Match the source drawing: +X down-right, +Y down-left, +Z up.
    camera.position.set(3, 3, 3);
    const labels = new CSS2DRenderer();
    labels.domElement.className = 'labels';
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    element.append(renderer.domElement, labels.domElement);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.minZoom = 0.1;
    controls.maxZoom = 20;
    controls.update();
    controls.saveState();
    resetView.current = () => controls.reset();

    const render = () => {
      renderer.render(scene, camera);
      labels.render(scene, camera);
    };
    let faceGroup: THREE.Group | undefined;
    const faceMaterials: THREE.MeshBasicMaterial[] = [];
    setFaceVisibility.current = visible => {
      if (visible && !faceGroup) {
        faceGroup = new THREE.Group();
        for (const color of faceColors) {
          faceMaterials.push(new THREE.MeshBasicMaterial({
            color, transparent: true, opacity: 0.26, depthWrite: false,
            side: THREE.DoubleSide, forceSinglePass: true,
          }));
        }
        for (const { axis, triangles } of findFaces(segments, junctions)) {
          const geometry = new THREE.BufferGeometry().setFromPoints(triangles.map(local));
          faceGroup.add(new THREE.Mesh(geometry, faceMaterials[axis]));
        }
        scene.add(faceGroup);
      }
      if (faceGroup) {
        faceGroup.visible = visible;
        render();
      }
    };
    const resize = () => {
      const width = Math.max(1, element.clientWidth);
      const height = Math.max(1, element.clientHeight);
      const aspect = width / height;
      camera.top = 1.25 * Math.max(1, 1 / aspect);
      camera.bottom = -camera.top;
      camera.right = camera.top * aspect;
      camera.left = -camera.right;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
      labels.setSize(width, height);
      render();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    controls.addEventListener('change', render);
    resize();

    return () => {
      observer.disconnect();
      controls.dispose();
      resetView.current = () => {};
      setFaceVisibility.current = () => {};
      faceGroup?.children.forEach(child => (child as THREE.Mesh).geometry.dispose());
      faceMaterials.forEach(material => material.dispose());
      lineGeometry.dispose();
      lineMaterial.dispose();
      markerGeometry.dispose();
      markerMaterial.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      labels.domElement.remove();
    };
  }, [segments, junctions]);

  useEffect(() => {
    setFaceVisibility.current(showFaces);
  }, [segments, junctions, showFaces]);

  return (
    <section className="viewport" aria-label="3D wireframe">
      <div className="canvas" ref={host} data-show-labels={showLabels} />
      {error && <p className="viewport-error" role="alert">{error}</p>}
      <div className="viewport-actions">
        <label className="label-toggle">
          <input
            type="checkbox"
            checked={showFaces}
            onChange={event => setShowFaces(event.currentTarget.checked)}
            disabled={Boolean(error)}
          />
          Shade closed faces
        </label>
        <label className="label-toggle">
          <input
            type="checkbox"
            checked={showLabels}
            onChange={event => setShowLabels(event.currentTarget.checked)}
            disabled={Boolean(error)}
          />
          Show junction labels
        </label>
        <button className="reset" onClick={() => resetView.current()} disabled={Boolean(error)}>
          Reset view
        </button>
      </div>
      <p className="controls-hint">Drag to orbit · Scroll to zoom</p>
    </section>
  );
}
