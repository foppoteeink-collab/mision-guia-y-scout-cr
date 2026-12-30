import test from "node:test";
import assert from "node:assert/strict";
import {
  MINIGAME_CATALOG,
  MINIGAME_IDS,
  getMinigameConfig,
  resolveMatchConfig,
  buildLobbyRoster,
} from "../src/ui/minigameLobby.js";

test("formato y alcance: 1v1 y 2v2 usan scope park, y 4v4 usa scope neighborhood", () => {
  const oneVsOne = resolveMatchConfig("robando_la_caza", { format: "1v1", matchmakingMode: "red" });
  assert.equal(oneVsOne.format, "1v1");
  assert.equal(oneVsOne.scope, "park");
  assert.equal(oneVsOne.teamSize, 1);
  assert.equal(oneVsOne.totalPlayers, 2);

  const twoVsTwo = resolveMatchConfig("robando_la_caza", { format: "2v2", matchmakingMode: "group" });
  assert.equal(twoVsTwo.format, "2v2");
  assert.equal(twoVsTwo.scope, "park");
  assert.equal(twoVsTwo.teamSize, 2);
  assert.equal(twoVsTwo.totalPlayers, 4);

  const fourVsFour = resolveMatchConfig("robando_la_caza", { format: "4v4", matchmakingMode: "red" });
  assert.equal(fourVsFour.format, "4v4");
  assert.equal(fourVsFour.scope, "neighborhood");
  assert.equal(fourVsFour.teamSize, 4);
  assert.equal(fourVsFour.totalPlayers, 8);

  const argolla1v1 = resolveMatchConfig("argolla_india", { format: "1v1" });
  assert.equal(argolla1v1.scope, "park");
  assert.equal(argolla1v1.teamSize, 1);

  const argolla2v2 = resolveMatchConfig("argolla_india", { format: "2v2" });
  assert.equal(argolla2v2.scope, "park");
  assert.equal(argolla2v2.teamSize, 2);
});

test("relleno automático de slots libres con Bots Scout según modo (red, group, bots)", () => {
  const player = { name: "Juan Diego", groupNumber: 10, patrolLabel: "Águilas", avatar: "scout" };
  const peers = [
    { id: "p1", name: "Ana G.", groupNumber: 10, patrolLabel: "Jaguares", avatar: "guia" },
    { id: "p2", name: "Luis M.", groupNumber: 42, patrolLabel: "Quetzales", avatar: "scout" },
  ];

  // Modo "red": acepta compañeros de cualquier grupo y rellena el resto con Bots
  const redRoster = buildLobbyRoster("robando_la_caza", {
    format: "2v2",
    matchmakingMode: "red",
    player,
    peers,
  });
  assert.equal(redRoster.allyTeam.length, 2);
  assert.equal(redRoster.rivalTeam.length, 2);
  assert.equal(redRoster.readyCount, 4);
  assert.equal(redRoster.humanCount, 3);
  assert.equal(redRoster.botCount, 1);
  assert.equal(redRoster.allyTeam[0].isSelf, true);
  assert.equal(redRoster.allyTeam[1].name, "Ana G.");
  assert.equal(redRoster.rivalTeam[0].name, "Luis M.");
  assert.equal(redRoster.rivalTeam[1].isBot, true);
  assert.equal(redRoster.rivalTeam[1].subtitle, "[BOT]");
  assert.equal(redRoster.rivalTeam[1].badge, "LISTO");

  // Modo "group": solo toma compañeros del mismo grupo (Grupo 10) y rellena el resto con Bots
  const groupRoster = buildLobbyRoster("robando_la_caza", {
    format: "2v2",
    matchmakingMode: "group",
    player,
    peers,
  });
  assert.equal(groupRoster.humanCount, 2);
  assert.equal(groupRoster.botCount, 2);
  assert.equal(groupRoster.allyTeam[1].name, "Ana G.");
  assert.equal(groupRoster.rivalTeam[0].isBot, true);
  assert.equal(groupRoster.rivalTeam[1].isBot, true);

  // Modo "bots": ignora compañeros reales y rellena todos los demás espacios con Bots
  const botsRoster = buildLobbyRoster("robando_la_caza", {
    format: "4v4",
    matchmakingMode: "bots",
    player,
    peers,
  });
  assert.equal(botsRoster.scope, "neighborhood");
  assert.equal(botsRoster.allyTeam.length, 4);
  assert.equal(botsRoster.rivalTeam.length, 4);
  assert.equal(botsRoster.humanCount, 1);
  assert.equal(botsRoster.botCount, 7);
  assert.equal(botsRoster.readyCount, 8);
});

test("configuración válida para los 4 minijuegos del catálogo", () => {
  assert.equal(MINIGAME_CATALOG.length, 4);
  assert.deepEqual(
    MINIGAME_CATALOG.map((g) => g.id),
    [...MINIGAME_IDS]
  );

  for (const id of MINIGAME_IDS) {
    const cfg = getMinigameConfig(id);
    assert.ok(cfg, `Missing config for ${id}`);
    assert.ok(cfg.title.length > 0);
    assert.ok(cfg.subtitle.length > 0);
    assert.match(cfg.image, /^\/ui\/minigames\/card_[a-z_]+\.webp$/);
    assert.equal(cfg.steps.length, 3);
    assert.ok(cfg.controls.length >= 2);

    const roster = buildLobbyRoster(id, {
      player: { name: "Scout", groupNumber: 10, patrolLabel: "Águilas" },
    });
    assert.equal(roster.gameId, id);
    assert.equal(roster.allyTeam[0].isSelf, true);
    if (cfg.kind === "solo") {
      assert.equal(roster.format, "solo");
      assert.equal(roster.rivalTeam.length, 0);
      assert.equal(roster.totalPlayers, 1);
    } else {
      assert.ok(roster.rivalTeam.length >= 1);
      assert.equal(roster.readyCount, roster.totalPlayers);
    }
  }
});
