import { useEffect, useRef } from "react";
import { useBoardStore } from "../../stores/boardStore";
import { useViewStore } from "../../stores/viewStore";
import type { Primitive, Shape3DPrimitive } from "shared/primitives";
import * as THREE from "three";
import styles from "./Canvas3D.module.css";

const buildGeometry = (primitive: Shape3DPrimitive) => {
  if (primitive.shape === "sphere") {
    const radius = Math.max(1, Math.min(primitive.size.x, primitive.size.y) / 2);
    return new THREE.SphereGeometry(radius, 36, 24);
  }
  if (primitive.shape === "cube") {
    return new THREE.BoxGeometry(
      Math.max(1, primitive.size.x),
      Math.max(1, primitive.size.y),
      Math.max(1, primitive.size.z)
    );
  }
  if (primitive.shape === "cylinder") {
    const radius = Math.max(1, Math.min(primitive.size.x, primitive.size.z) / 2);
    return new THREE.CylinderGeometry(radius, radius, Math.max(1, primitive.size.y), 28, 1);
  }
  if (primitive.shape === "cone") {
    const radius = Math.max(1, Math.min(primitive.size.x, primitive.size.z) / 2);
    return new THREE.ConeGeometry(radius, Math.max(1, primitive.size.y), 28, 1);
  }
  const radius = Math.max(1, Math.min(primitive.size.x, primitive.size.z) / 2);
  return new THREE.ConeGeometry(radius, Math.max(1, primitive.size.y), 4, 1);
};

const isShape3d = (primitive: Primitive): primitive is Shape3DPrimitive => primitive.type === "shape3d";

type Entry = { primitive: Shape3DPrimitive; group: THREE.Group };

const buildGroup = (primitive: Shape3DPrimitive) => {
  const geometry = buildGeometry(primitive);
  const color = new THREE.Color(primitive.color);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.1 }));
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(geometry),
    new THREE.LineBasicMaterial({ color: color.clone().multiplyScalar(0.6), transparent: true, opacity: 0.9 })
  );
  const group = new THREE.Group();
  group.add(mesh, edges);
  return group;
};

const place = (group: THREE.Group, primitive: Shape3DPrimitive) => {
  group.position.set(primitive.position.x, -primitive.position.y, primitive.position.z);
  group.rotation.set(primitive.rotation.x, primitive.rotation.y, primitive.rotation.z);
};

const disposeGroup = (group: THREE.Group) => {
  group.traverse((child: THREE.Object3D) => {
    if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) {
      child.geometry.dispose();
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      materials.forEach((material: THREE.Material) => material.dispose());
    }
  });
};

/**
 * The 3D shapes on the board. Runs outside React: it keeps one mesh per shape,
 * rebuilds a mesh only when that shape's size or color changes, and renders at
 * most once per frame when the shapes or the viewport change.
 */
export const Canvas3D = () => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio || 1);
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const directional = new THREE.DirectionalLight(0xffffff, 0.6);
    directional.position.set(120, 180, 200);
    scene.add(new THREE.AmbientLight(0xffffff, 0.7), directional);

    const camera = new THREE.OrthographicCamera(0, 1, 0, -1, -2000, 2000);
    camera.position.z = 800;

    const entries = new Map<string, Entry>();
    let synced: Primitive[] | null = null;
    let width = 1;
    let height = 1;
    let frame = 0;

    const syncShapes = (primitives: Primitive[]) => {
      if (primitives === synced) return;
      synced = primitives;
      const seen = new Set<string>();
      for (const primitive of primitives) {
        if (!isShape3d(primitive)) continue;
        seen.add(primitive.id);
        let entry = entries.get(primitive.id);
        if (entry?.primitive === primitive) continue;
        const previous = entry?.primitive;
        const reusable =
          previous &&
          previous.shape === primitive.shape &&
          previous.color === primitive.color &&
          previous.size.x === primitive.size.x &&
          previous.size.y === primitive.size.y &&
          previous.size.z === primitive.size.z;
        if (entry && !reusable) {
          scene.remove(entry.group);
          disposeGroup(entry.group);
          entry = undefined;
        }
        if (!entry) {
          entry = { primitive, group: buildGroup(primitive) };
          scene.add(entry.group);
          entries.set(primitive.id, entry);
        }
        entry.primitive = primitive;
        place(entry.group, primitive);
      }
      for (const [id, entry] of entries) {
        if (seen.has(id)) continue;
        scene.remove(entry.group);
        disposeGroup(entry.group);
        entries.delete(id);
      }
    };

    const render = () => {
      frame = 0;
      syncShapes(useBoardStore.getState().primitives);
      const { scale, offsetX, offsetY } = useViewStore.getState().transform;
      camera.right = width / scale;
      camera.bottom = -height / scale;
      camera.updateProjectionMatrix();
      scene.position.set(offsetX / scale, -offsetY / scale, 0);
      renderer.render(scene, camera);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(render);
    };

    const observer = new ResizeObserver(([entry]) => {
      width = Math.max(1, entry.contentRect.width);
      height = Math.max(1, entry.contentRect.height);
      renderer.setSize(width, height, false);
      // Resizing clears the drawing buffer, so paint again before the browser does.
      if (frame) cancelAnimationFrame(frame);
      render();
    });
    observer.observe(container);

    const unsubscribeBoard = useBoardStore.subscribe((state, previous) => {
      if (state.primitives !== previous.primitives) schedule();
    });
    const unsubscribeView = useViewStore.subscribe(schedule);
    schedule();

    return () => {
      if (frame) cancelAnimationFrame(frame);
      observer.disconnect();
      unsubscribeBoard();
      unsubscribeView();
      entries.forEach((entry) => disposeGroup(entry.group));
      entries.clear();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return <div ref={mountRef} className={styles.root} />;
};
