/* Fork-only (see CUSTOM.md): "Check for Updates…" for a self-built app.
 *
 * Upstream's updater downloads Amos's signed releases, which would replace this
 * fork's custom build. A self-built app instead updates from its own git
 * checkout: scripts/fork/update-local.sh writes
 *   <userData>/fork-update.json  { "repo": "/path/to/learnharness-nb" }
 * when it installs the app. When that file names a checkout, the menu item and
 * Settings' "Check for updates" run this flow instead of electron-updater:
 *   git fetch -> "N new changes. Update now?" -> run update-local.sh in the
 *   background (it rebuilds, quits this app, swaps the new one in, reopens).
 * Without the file the app behaves exactly like upstream. */
const { spawn, execFile } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const EXTRA_PATH = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"];

function shellEnv() {
	const current = (process.env.PATH || "").split(":").filter(Boolean);
	return { ...process.env, PATH: [...new Set([...EXTRA_PATH, ...current])].join(":") };
}

function forkRepo(app) {
	try {
		const { repo } = JSON.parse(fs.readFileSync(path.join(app.getPath("userData"), "fork-update.json"), "utf8"));
		if (typeof repo === "string" && fs.existsSync(path.join(repo, "scripts", "fork", "update-local.sh"))) return repo;
	} catch {
		/* no file: not a fork build */
	}
	return null;
}

function git(repo, args) {
	return new Promise((resolve, reject) => {
		execFile("git", args, { cwd: repo, env: shellEnv(), timeout: 60_000 }, (err, stdout, stderr) =>
			err ? reject(new Error((stderr || err.message).trim())) : resolve(stdout.trim()),
		);
	});
}

let running = false;

/** Manual check: ask, then start the background update. */
async function checkForkUpdates({ app, dialog, log, parent }) {
	const repo = forkRepo(app);
	if (!repo || running) return;
	running = true;
	const show = (opts) => (parent ? dialog.showMessageBox(parent, opts) : dialog.showMessageBox(opts));
	try {
		await git(repo, ["fetch", "--quiet", "origin", "main"]);
		const count = Number(await git(repo, ["rev-list", "--count", "HEAD..origin/main"]));
		if (!count) {
			await show({ type: "info", message: "LearnHarness is up to date", detail: `Your build matches the latest main of your fork.\n\n${repo}` });
			return;
		}
		const subjects = (await git(repo, ["log", "--no-merges", "--format=• %s", "-n", "12", "HEAD..origin/main"])).split("\n");
		const { response } = await show({
			type: "question",
			buttons: ["Update and Restart", "Later"],
			defaultId: 0,
			cancelId: 1,
			message: `${count} new change${count === 1 ? "" : "s"} on your fork's main`,
			detail:
				`${subjects.join("\n")}${count > 12 ? "\n…" : ""}\n\n` +
				"LearnHarness keeps running while it rebuilds (a few minutes), then closes and reopens on the new version. " +
				"If the build fails, nothing changes and you'll get a notification.",
		});
		if (response !== 0) return;
		const logFile = path.join(app.getPath("logs"), "fork-update.log");
		fs.mkdirSync(path.dirname(logFile), { recursive: true });
		const out = fs.openSync(logFile, "a");
		const child = spawn("/bin/bash", [path.join(repo, "scripts", "fork", "update-local.sh"), "--from-app"], {
			cwd: repo,
			env: shellEnv(),
			detached: true,
			stdio: ["ignore", out, out],
		});
		child.unref();
		log(`fork-update: started update-local.sh (pid ${child.pid}), log ${logFile}`);
	} catch (err) {
		log(`fork-update: check failed: ${err?.message ?? err}`);
		await show({ type: "error", message: "Couldn't check for updates", detail: String(err?.message ?? err) });
	} finally {
		running = false;
	}
}

module.exports = { forkRepo, checkForkUpdates };
