import * as THREE from "three";

export function createCommunityMeshes(shared) {
  const { AVATAR_SCALE, markersLayer, rootGroup, getActiveQuest } = shared;

  function buildNeighborMesh(shirtHex) {
    const g = new THREE.Group();
    const s = AVATAR_SCALE * 0.96;

    const legs = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.2, 0.46, 8),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85 })
    );
    legs.position.y = 0.24;
    const torso = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.56, 0.28),
      new THREE.MeshStandardMaterial({ color: shirtHex, roughness: 0.75 })
    );
    torso.position.y = 0.74;
    torso.castShadow = true;
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 12, 12),
      new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.7 })
    );
    head.position.y = 1.24;
    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.23, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
      new THREE.MeshStandardMaterial({ color: 0x3b2314, roughness: 0.9 })
    );
    hair.position.y = 1.27;

    g.add(legs, torso, head, hair);
    g.scale.setScalar(s);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.11, 0.16, 18),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.025;

    const wrap = new THREE.Group();
    wrap.add(g, ring);
    wrap.userData = { inner: g, ring };
    return wrap;
  }

  function buildEventMesh(npcType) {
    const g = new THREE.Group();
    const s = AVATAR_SCALE;

    if (npcType === "elder") {
      const coat = new THREE.Mesh(
        new THREE.CylinderGeometry(0.25, 0.38, 0.96, 10),
        new THREE.MeshStandardMaterial({ color: 0x7c3aed, roughness: 0.85 })
      );
      coat.position.y = 0.5;
      coat.castShadow = true;
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 12, 12),
        new THREE.MeshStandardMaterial({ color: 0xf1c27d })
      );
      head.position.y = 1.2;
      const hair = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 10, 10),
        new THREE.MeshStandardMaterial({ color: 0xf1f5f9 })
      );
      hair.position.set(0, 1.38, -0.12);
      const cane = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.035, 0.88, 6),
        new THREE.MeshStandardMaterial({ color: 0x78350f })
      );
      cane.position.set(0.38, 0.44, 0.14);

      const bag1 = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, 0.44, 0.24),
        new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.7 })
      );
      bag1.position.set(-0.42, 0.46, 0.16);
      bag1.castShadow = true;
      const bag1Top = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.12, 0.2),
        new THREE.MeshStandardMaterial({ color: 0x22c55e })
      );
      bag1Top.position.set(-0.42, 0.72, 0.16);

      const bag2 = new THREE.Mesh(
        new THREE.BoxGeometry(0.34, 0.4, 0.22),
        new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.7 })
      );
      bag2.position.set(0.42, 0.44, -0.05);
      bag2.castShadow = true;

      g.userData.bags = [bag1, bag1Top, bag2];
      g.add(coat, head, hair, cane, bag1, bag1Top, bag2);
      g.scale.setScalar(s * 1.08);
    } else if (npcType === "dog") {
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.48, 0.34, 0.76),
        new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.88 })
      );
      body.position.y = 0.36;
      body.castShadow = true;
      const head = new THREE.Mesh(
        new THREE.BoxGeometry(0.34, 0.32, 0.36),
        new THREE.MeshStandardMaterial({ color: 0xeab308 })
      );
      head.position.set(0, 0.6, 0.4);
      const collar = new THREE.Mesh(
        new THREE.TorusGeometry(0.17, 0.045, 6, 12),
        new THREE.MeshStandardMaterial({ color: 0xef4444 })
      );
      collar.position.set(0, 0.49, 0.26);
      const tail = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 0.11, 0.34),
        new THREE.MeshStandardMaterial({ color: 0xd97706 })
      );
      tail.position.set(0, 0.54, -0.44);
      tail.rotation.x = 0.6;
      g.userData.tail = tail;
      g.add(body, head, collar, tail);
      g.scale.setScalar(s * 0.92);
    } else if (npcType === "trash") {
      const cleanBin = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.22, 0.16),
        new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.6 })
      );
      cleanBin.position.y = 0.11;
      cleanBin.visible = false;
      const pile = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.08, 0),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8 })
      );
      pile.position.y = 0.06;
      g.userData.pile = pile;
      g.userData.cleanBin = cleanBin;
      g.add(pile, cleanBin);
    } else if (npcType === "cyclist") {
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.48, 0.64, 0.3),
        new THREE.MeshStandardMaterial({ color: 0x0284c7 })
      );
      body.position.y = 0.65;
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 12, 12),
        new THREE.MeshStandardMaterial({ color: 0xf1c27d })
      );
      head.position.y = 1.15;
      const helmet = new THREE.Mesh(
        new THREE.SphereGeometry(0.26, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
        new THREE.MeshStandardMaterial({ color: 0xef4444 })
      );
      helmet.position.y = 1.18;
      const wheelGeo = new THREE.TorusGeometry(0.32, 0.06, 8, 16);
      const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1e293b });
      const w1 = new THREE.Mesh(wheelGeo, wheelMat);
      w1.position.set(0.45, 0.34, 0.32);
      const w2 = w1.clone();
      w2.position.z = -0.32;
      g.add(body, head, helmet, w1, w2);
      g.scale.setScalar(s);
    } else {
      const planter = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.11, 0.08, 8),
        new THREE.MeshStandardMaterial({ color: 0x92400e })
      );
      planter.position.y = 0.04;
      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.028, 0.24, 6),
        new THREE.MeshStandardMaterial({ color: 0x6b4c35 })
      );
      stem.position.y = 0.16;
      const leaves = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.11, 0),
        new THREE.MeshStandardMaterial({ color: 0x4ade80 })
      );
      leaves.position.y = 0.28;
      const bloom = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.12, 0),
        new THREE.MeshStandardMaterial({ color: 0xf472b6 })
      );
      bloom.position.y = 0.36;
      bloom.visible = false;

      // Wooden tree guard (visible from Day 3+)
      const guard = new THREE.Group();
      const postGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.22, 6);
      const postMat = new THREE.MeshStandardMaterial({ color: 0xa16207 });
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(Math.cos(ang) * 0.13, 0.12, Math.sin(ang) * 0.13);
        guard.add(post);
      }
      guard.visible = false;

      // Weeds around base (visible only on Day 1 / Stage 0)
      const weeds = new THREE.Group();
      const weedMat = new THREE.MeshStandardMaterial({ color: 0x65a30d });
      for (let i = 0; i < 5; i++) {
        const ang = (i / 5) * Math.PI * 2;
        const w = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.09, 5), weedMat);
        w.position.set(Math.cos(ang) * 0.13, 0.06, Math.sin(ang) * 0.13);
        weeds.add(w);
      }

      g.userData.stem = stem;
      g.userData.leaves = leaves;
      g.userData.bloom = bloom;
      g.userData.guard = guard;
      g.userData.weeds = weeds;
      g.add(planter, stem, leaves, bloom, guard, weeds);
    }

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.12, 0.17, 20),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.028;

    const wrapper = new THREE.Group();
    wrapper.add(g, ring);
    wrapper.userData = { inner: g, ring };
    return wrapper;
  }

  function createDestinationBeacon(pos, labelText, colorHex = 0x22c55e) {
    const grp = new THREE.Group();
    grp.position.copy(pos);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.28, 24),
      new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide, transparent: true, opacity: 0.92 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.035;
    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.08, 0.55, 8),
      new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.55 })
    );
    pillar.position.y = 0.28;
    grp.add(ring, pillar);
    rootGroup.add(grp);

    const el = document.createElement("div");
    el.className = "event-marker done";
    el.style.borderColor = colorHex === 0xf59e0b ? "#f59e0b" : colorHex === 0x38bdf8 ? "#38bdf8" : "#4ade80";
    el.textContent = labelText;
    markersLayer.appendChild(el);
    return { grp, el, pos: pos.clone() };
  }

  function replaceBeacon(pos, labelText, colorHex = 0x22c55e) {
    if (getActiveQuest() && getActiveQuest().targetBeacon) {
      rootGroup.remove(getActiveQuest().targetBeacon.grp);
      getActiveQuest().targetBeacon.el.remove();
    }
    const beacon = createDestinationBeacon(pos, labelText, colorHex);
    if (getActiveQuest()) getActiveQuest().targetBeacon = beacon;
    return beacon;
  }


  return { buildNeighborMesh, buildEventMesh, createDestinationBeacon, replaceBeacon };
}
