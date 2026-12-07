"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";

/** STL file viewer (port of Base44 STLViewer): drag to rotate, wheel to zoom, double click stops/starts rotation. */

function parseSTL(buffer: ArrayBuffer) {
  const head = new TextDecoder().decode(buffer.slice(0, 80));
  if (head.startsWith("solid") && !/facet/i.test(head)) {
    const ascii = parseASCIISTL(new TextDecoder().decode(buffer));
    if (ascii.positions.length) return ascii;
  }
  return parseBinarySTL(buffer);
}

function parseBinarySTL(buffer: ArrayBuffer) {
  const view = new DataView(buffer);
  const n = view.getUint32(80, true);
  const positions: number[] = [];
  const normals: number[] = [];
  let offset = 84;
  for (let i = 0; i < n; i++) {
    const nx = view.getFloat32(offset, true), ny = view.getFloat32(offset + 4, true), nz = view.getFloat32(offset + 8, true);
    offset += 12;
    for (let v = 0; v < 3; v++) {
      positions.push(view.getFloat32(offset, true), view.getFloat32(offset + 4, true), view.getFloat32(offset + 8, true));
      normals.push(nx, ny, nz);
      offset += 12;
    }
    offset += 2;
  }
  return { positions, normals };
}

function parseASCIISTL(text: string) {
  const positions: number[] = [];
  const normals: number[] = [];
  const normalRe = /facet normal\s+([\d.eE+-]+)\s+([\d.eE+-]+)\s+([\d.eE+-]+)/g;
  const vertexRe = /vertex\s+([\d.eE+-]+)\s+([\d.eE+-]+)\s+([\d.eE+-]+)/g;
  let nm: RegExpExecArray | null;
  while ((nm = normalRe.exec(text)) !== null) {
    const nx = parseFloat(nm[1]), ny = parseFloat(nm[2]), nz = parseFloat(nm[3]);
    for (let v = 0; v < 3; v++) {
      const vm = vertexRe.exec(text);
      if (!vm) break;
      positions.push(parseFloat(vm[1]), parseFloat(vm[2]), parseFloat(vm[3]));
      normals.push(nx, ny, nz);
    }
  }
  return { positions, normals };
}

export function STLViewer({ url }: { url: string }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    const mount = mountRef.current;
    if (!url || !mount) return;
    setState("loading");
    const width = mount.clientWidth, height = mount.clientHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1a1a2e);
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 10000);
    camera.position.set(0, 0, 5);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(window.devicePixelRatio);
    mount.appendChild(renderer.domElement);

    scene.add(new THREE.AmbientLight(0xffffff, 0.5));
    const dir1 = new THREE.DirectionalLight(0xffffff, 1);
    dir1.position.set(1, 2, 3);
    scene.add(dir1);
    const dir2 = new THREE.DirectionalLight(0x8888ff, 0.4);
    dir2.position.set(-2, -1, -2);
    scene.add(dir2);

    let autoRotate = true;
    let animId = 0;
    let mesh: THREE.Mesh | null = null;
    let dragging = false;
    let prev = { x: 0, y: 0 };
    let cancelled = false;

    const onDown = (e: MouseEvent) => { dragging = true; prev = { x: e.clientX, y: e.clientY }; };
    const onMove = (e: MouseEvent) => {
      if (!dragging || !mesh) return;
      mesh.rotation.y += (e.clientX - prev.x) * 0.01;
      mesh.rotation.x += (e.clientY - prev.y) * 0.01;
      prev = { x: e.clientX, y: e.clientY };
    };
    const onUp = () => { dragging = false; };
    const onWheel = (e: WheelEvent) => { camera.position.z = Math.max(0.5, camera.position.z + e.deltaY * 0.01); };
    const onDbl = () => { autoRotate = !autoRotate; };
    const onResize = () => {
      const w = mount.clientWidth, h = mount.clientHeight;
      camera.aspect = w / h; camera.updateProjectionMatrix(); renderer.setSize(w, h);
    };
    mount.addEventListener("mousedown", onDown);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    mount.addEventListener("wheel", onWheel, { passive: true });
    mount.addEventListener("dblclick", onDbl);
    window.addEventListener("resize", onResize);

    fetch(url)
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); })
      .then((buffer) => {
        if (cancelled) return;
        const { positions, normals } = parseSTL(buffer);
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
        geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
        geometry.computeBoundingBox();
        const center = new THREE.Vector3();
        geometry.boundingBox!.getCenter(center);
        geometry.translate(-center.x, -center.y, -center.z);
        geometry.computeBoundingSphere();
        camera.position.z = geometry.boundingSphere!.radius * 2.5;
        const material = new THREE.MeshPhongMaterial({ color: 0x3593d3, specular: 0x444444, shininess: 60, side: THREE.DoubleSide });
        mesh = new THREE.Mesh(geometry, material);
        scene.add(mesh);
        setState("ready");
      })
      .catch(() => { if (!cancelled) setState("error"); });

    const animate = () => {
      animId = requestAnimationFrame(animate);
      if (mesh && autoRotate && !dragging) mesh.rotation.y += 0.003;
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelled = true;
      cancelAnimationFrame(animId);
      mount.removeEventListener("mousedown", onDown);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      mount.removeEventListener("wheel", onWheel);
      mount.removeEventListener("dblclick", onDbl);
      window.removeEventListener("resize", onResize);
      mesh?.geometry.dispose();
      renderer.dispose();
      if (mount.contains(renderer.domElement)) mount.removeChild(renderer.domElement);
    };
  }, [url]);

  return (
    <div className="relative w-full h-full" style={{ minHeight: 300 }}>
      <div ref={mountRef} className="w-full h-full rounded-lg overflow-hidden cursor-grab active:cursor-grabbing" />
      {state !== "ready" && (
        <p className="absolute inset-0 flex items-center justify-center text-sm text-white/80 pointer-events-none">
          {state === "loading" ? "Loading 3D model…" : "Could not load the 3D model."}
        </p>
      )}
    </div>
  );
}
