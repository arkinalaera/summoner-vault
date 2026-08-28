/**
 * LCU Logout - Script standalone
 *
 * Déconnecte le compte actuellement connecté au client League of Legends
 * via l'API LCU (League Client Update).
 *
 * Usage: node scripts/lcu-logout.cjs
 */

const https = require("https");
const { exec } = require("child_process");

// Agent HTTPS qui ignore le certificat auto-signé du client LoL
const agent = new https.Agent({ rejectUnauthorized: false });

// ─── Étape 1 : Trouver le processus LeagueClientUx et extraire port + token ───

function getLockInfo() {
  return new Promise((resolve, reject) => {
    exec(
      "wmic PROCESS WHERE name='LeagueClientUx.exe' GET commandline",
      { windowsHide: true },
      (error, stdout = "") => {
        if (error || !stdout) {
          return reject(
            new Error(
              "Impossible de trouver le processus LeagueClientUx.exe.\n" +
              "Assurez-vous que le client League of Legends est lance."
            )
          );
        }

        const portMatch = stdout.match(/--app-port=(\d+)/);
        const tokenMatch = stdout.match(/--remoting-auth-token=([\w-]+)/);

        if (!portMatch || !tokenMatch) {
          return reject(
            new Error(
              "Impossible d'extraire le port ou le token d'authentification.\n" +
              "Le client est peut-etre en cours de demarrage."
            )
          );
        }

        resolve({
          port: Number(portMatch[1]),
          password: tokenMatch[1].replace(/["']/g, ""),
        });
      }
    );
  });
}

// ─── Étape 2 : Requête HTTP vers l'API LCU ───

function lcuRequest(lockInfo, method, path, body) {
  const bodyStr = body ? JSON.stringify(body) : undefined;
  const headers = {
    Authorization: `Basic ${Buffer.from(`riot:${lockInfo.password}`).toString("base64")}`,
  };
  if (bodyStr) {
    headers["Content-Type"] = "application/json";
    headers["Content-Length"] = Buffer.byteLength(bodyStr);
  }

  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: "127.0.0.1",
        port: lockInfo.port,
        path,
        method,
        agent,
        headers,
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          let parsed;
          try {
            parsed = JSON.parse(data);
          } catch {
            parsed = data;
          }
          resolve({ status: res.statusCode, body: parsed });
        });
      }
    );
    req.on("error", reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

// ─── Étape 3 : Séquence de déconnexion ───

async function logout() {
  console.log("=== LCU Logout ===\n");

  // 1. Récupérer les infos de connexion au client
  console.log("[1/4] Recherche du client League of Legends...");
  const lockInfo = await getLockInfo();
  console.log(`  -> Client trouve sur le port ${lockInfo.port}\n`);

  // 2. Récupérer les infos du joueur connecté
  console.log("[2/4] Recuperation du compte connecte...");
  const summoner = await lcuRequest(lockInfo, "GET", "/lol-summoner/v1/current-summoner");
  if (summoner.status === 200 && summoner.body) {
    console.log(`  -> Compte connecte : ${summoner.body.displayName || summoner.body.gameName || "Inconnu"}`);
    if (summoner.body.gameName && summoner.body.tagLine) {
      console.log(`  -> Riot ID : ${summoner.body.gameName}#${summoner.body.tagLine}`);
    }
    console.log();
  } else {
    console.log("  -> Aucun compte connecte detecte.\n");
  }

  // 3. Déconnecter via l'API RSO (Riot Sign-On)
  console.log("[3/4] Deconnexion du compte...");
  const logoutResult = await lcuRequest(
    lockInfo,
    "DELETE",
    "/lol-rso-auth/v1/session"
  );

  if (logoutResult.status >= 200 && logoutResult.status < 300) {
    console.log("  -> Session RSO supprimee avec succes.\n");
  } else if (logoutResult.status === 404) {
    // Fallback : essayer l'ancien endpoint
    console.log("  -> Endpoint RSO non disponible, tentative alternative...");
    const fallback = await lcuRequest(lockInfo, "POST", "/lol-login/v1/session/invoke", {
      destination: "lcdsServiceProxy",
      method: "call",
      args: [null, "teambuilder-draft", "quitV2", ""],
    });

    // Essayer aussi de quitter via process-control
    const quitResult = await lcuRequest(
      lockInfo,
      "POST",
      "/process-control/v1/process/quit"
    );
    console.log(`  -> Quit: status ${quitResult.status}\n`);
  } else {
    console.log(`  -> Reponse logout: status ${logoutResult.status}`);
    if (logoutResult.body) {
      console.log(`  -> Details: ${JSON.stringify(logoutResult.body)}`);
    }
    console.log();
  }

  // 4. Vérification
  console.log("[4/4] Verification...");
  // Petit délai pour laisser le client traiter la déconnexion
  await new Promise((r) => setTimeout(r, 1500));

  try {
    const check = await lcuRequest(lockInfo, "GET", "/lol-summoner/v1/current-summoner");
    if (check.status === 200 && check.body && check.body.displayName) {
      console.log(`  -> Attention: le compte "${check.body.displayName}" semble toujours connecte.`);
      console.log("     Le client va probablement se rediriger vers l'ecran de connexion.\n");
    } else {
      console.log("  -> Deconnexion confirmee !\n");
    }
  } catch {
    console.log("  -> Le client se reinitialise (deconnexion en cours).\n");
  }

  console.log("=== Termine ===");
}

// ─── Lancement ───

logout().catch((err) => {
  console.error("\n[ERREUR]", err.message);
  process.exit(1);
});
