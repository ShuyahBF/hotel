// Test de la logique pure du mode hors connexion : node frontend/tests/horsLigne.test.mjs
import assert from "node:assert/strict";
import { classerReponse, cleCache, ecritureMettableEnFile, lectureCachable, nouvelleCle, prochainElement } from "../src/lib/horsLigne.js";

// Classification des réponses du serveur lors d'un rejeu
assert.equal(classerReponse(200), "succes");
assert.equal(classerReponse(409), "conflit");
assert.equal(classerReponse(403), "conflit");
assert.equal(classerReponse(0), "reessayer");
assert.equal(classerReponse(503), "reessayer");
assert.equal(classerReponse(401), "reessayer");
// Ordre de la file : le plus ancien en attente d'abord, les conflits sont ignorés
const file = [{ cle: "b", ordre: 2, etat: "attente" }, { cle: "a", ordre: 1, etat: "conflit" }, { cle: "c", ordre: 3, etat: "attente" }];
assert.equal(prochainElement(file).cle, "b");
assert.equal(prochainElement([{ cle: "a", ordre: 1, etat: "conflit" }]), null);
// Listes blanches
assert.ok(lectureCachable("/chambres/12") && lectureCachable("/reservations?x=1") && !lectureCachable("/utilisateurs"));
assert.ok(ecritureMettableEnFile("POST", "/reservations") && ecritureMettableEnFile("POST", "/reservations/7/arrivee") && !ecritureMettableEnFile("DELETE", "/reservations/7"));
assert.ok(!ecritureMettableEnFile("POST", "/parametres"));
// Clés
assert.equal(cleCache("/x", { b: 2, a: 1, c: "" }), "/x?a=1&b=2");
assert.match(nouvelleCle(), /^[A-Za-z0-9_-]{8,64}$/);
console.log("horsLigne : OK");
