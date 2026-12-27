/* Fork-only (see CUSTOM.md): "Check for Updates…" for a self-built app.
 *
 * Upstream's updater downloads Amos's signed releases, which would replace this
 * fork's custom build. A self-built app instead updates from its own git
 * checkout: scripts/fork/update-local.sh writes
 *   <userData>/fork-update.json  { "repo": "/path/to/learnharness-nb" }
 * when it installs the app. When that file names a checkout, the menu item and
 * Settings' "Check for updates" run this flow instead of electron-updater:
 *   fetch the fork's main AND upstream's main (Amos's) -> work out what a
 *   build would contain -> "N new changes. Update now?" -> run
 *   update-local.sh in the background (it merges upstream locally when that
 *   merges cleanly, rebuilds, quits this app, swaps the new one in, reopens).
 * Upstream changes that conflict with the fork's own are held back, and the
 * dialog says so (the daily sync's GitHub PR is where they get resolved).
 * Without the file the app behaves exactly like upstream. */
const { spawn, execFile } = require("node:child_process");
const { shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const UPSTREAM_URL = "https://github.com/amosblomqvist/learnharness";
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

/** Like git() but resolves with the exit code instead of rejecting on 1. */
function gitStatus(repo, args) {
	return new Promise((resolve, reject) => {
		execFile("git", args, { cwd: repo, env: shellEnv(), timeout: 60_000 }, (err, stdout, stderr) => {
			if (err && typeof err.code !== "number") return reject(new Error((stderr || err.message).trim()));
			resolve({ code: err ? err.code : 0, stdout: stdout.trim() });
		});
	});
}

/** The fork's GitHub page, from the checkout's origin URL. */
async function forkWebUrl(repo) {
	try {
		const url = await git(repo, ["remote", "get-url", "origin"]);
		const m = url.match(/github\.com[:/](.+?)(?:\.git)?$/);
		return m ? `https://github.com/${m[1]}` : null;
	} catch {
		return null;
	}
}

/**
 * What an update would bring in, without touching the working tree.
 * `held` > 0 means upstream has changes that don't merge cleanly with the
 * fork's main, so a build would leave them out.
 */
async function planUpdate(repo) {
	await git(repo, ["fetch", "--quiet", "origin", "main"]);
	await git(repo, ["fetch", "--quiet", UPSTREAM_URL, "+main:refs/remotes/upstream/main"]);
	const upstreamAhead = Number(await git(repo, ["rev-list", "--count", "origin/main..upstream/main"]));
	let targets = ["origin/main"];
	let targetTree = await git(repo, ["rev-parse", "origin/main^{tree}"]);
	let held = 0;
	let conflicts = [];
	if (upstreamAhead > 0) {
		// git >= 2.38: a dry-run merge. Exit 0 = clean (first line is the
		// tree), 1 = conflicts (the conflicted paths follow the tree line).
		const trial = await gitStatus(repo, ["merge-tree", "--write-tree", "--name-only", "--no-messages", "origin/main", "upstream/main"]);
		const lines = trial.stdout.split("\n").filter(Boolean);
		if (trial.code === 0) {
			targets = ["origin/main", "upstream/main"];
			targetTree = lines[0];
		} else if (trial.code === 1) {
			held = upstreamAhead;
			conflicts = [...new Set(lines.slice(1))];
		} else {
			throw new Error(`git merge-tree failed (${trial.code}); git 2.38 or newer is needed`);
		}
	}
	const headTree = await git(repo, ["rev-parse", "HEAD^{tree}"]);
	const upToDate = headTree === targetTree;
	const count = upToDate ? 0 : Number(await git(repo, ["rev-list", "--count", "--no-merges", ...targets, "^HEAD"]));
	const subjects = upToDate ? [] : (await git(repo, ["log", "--no-merges", "--format=• %s", "-n", "12", ...targets, "^HEAD"])).split("\n").filter(Boolean);
	return { upToDate, count, subjects, held, conflicts, upstreamAhead };
}

let running = false;

/** Manual check: ask, then start the background update. */
async function checkForkUpdates({ app, dialog, log, parent }) {
	const repo = forkRepo(app);
	if (!repo || running) return;
	running = true;
	const show = (opts) => (parent ? dialog.showMessageBox(parent, opts) : dialog.showMessageBox(opts));
	try {
		const plan = await planUpdate(repo);
		const web = await forkWebUrl(repo);
		const heldNote = plan.held
			? `${plan.held} newer change${plan.held === 1 ? "" : "s"} from Amos's main ${plan.held === 1 ? "is" : "are"} held back: ` +
				`${plan.held === 1 ? "it conflicts" : "they conflict"} with your changes in\n` +
				plan.conflicts.slice(0, 8).map((f) => `  ${f}`).join("\n") +
				(plan.conflicts.length > 8 ? "\n  …" : "") +
				"\nOnce that's resolved on GitHub (the \"Upstream sync\" pull request), they'll show up here."
			: "";
		const openSyncPRs = () => {
			if (web) shell.openExternal(`${web}/pulls?q=is%3Apr+is%3Aopen+label%3Aupstream-sync`);
		};
		if (plan.upToDate) {
			if (plan.held) {
				const { response } = await show({
					type: "warning",
					buttons: ["OK", "Open on GitHub"],
					defaultId: 0,
					cancelId: 0,
					message: "Up to date with your fork, but Amos's latest changes are held back",
					detail: heldNote,
				});
				if (response === 1) openSyncPRs();
			} else {
				await show({ type: "info", message: "LearnHarness is up to date", detail: `Your build has the latest of Amos's main and your fork's changes.\n\n${repo}` });
			}
			return;
		}
		const { response } = await show({
			type: "question",
			buttons: ["Update and Restart", "Later"],
			defaultId: 0,
			cancelId: 1,
			message: plan.count
				? `${plan.count} new change${plan.count === 1 ? "" : "s"} to install`
				: "An update is ready to install",
			detail:
				(plan.subjects.length ? `${plan.subjects.join("\n")}${plan.count > 12 ? "\n…" : ""}\n\n` : "") +
				(plan.held ? `${heldNote}\n\n` : "") +
				"Your own changes are kept. LearnHarness keeps running while it rebuilds (a few minutes), then closes and reopens on the new version. " +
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
