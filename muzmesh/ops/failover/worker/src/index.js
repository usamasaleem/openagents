// Watches the Mac's heartbeat and starts the standby VM when it stops. It is not in the site's request path.
import { AwsClient } from "aws4fetch";

// Each heartbeat is one KV write (free plan: 1,000 a day). The Mac beats every 3 min, so 10 min tolerates two misses.
const LIMIT_MS = 10 * 60 * 1000;

async function state(env) {
  const [mode, beat] = await Promise.all([env.STATE.get("mode"), env.STATE.get("beat")]);
  return { mode: mode || "mac", beatAgeSeconds: beat ? Math.round((Date.now() - Number(beat)) / 1000) : null };
}

async function startVm(env) {
  const aws = new AwsClient({ accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY, region: env.REGION, service: "ec2" });
  const r = await aws.fetch(`https://ec2.${env.REGION}.amazonaws.com/?Action=StartInstances&InstanceId.1=${env.INSTANCE_ID}&Version=2016-11-15`);
  console.log("StartInstances", r.status);
}

export default {
  async fetch(request, env) {
    if (request.headers.get("authorization") !== `Bearer ${env.TOKEN}`) return new Response("not found", { status: 404 });
    const path = new URL(request.url).pathname;
    if (request.method === "POST" && path === "/heartbeat") await env.STATE.put("beat", String(Date.now()));
    else if (request.method === "POST" && path === "/reset") {
      await env.STATE.put("beat", String(Date.now()));
      await env.STATE.put("mode", "mac");
      return Response.json({ mode: "mac" });
    } else if (request.method === "POST" && path === "/disarm") {
      await env.STATE.put("mode", "off");
      return Response.json({ mode: "off" });
    } else if (path !== "/state") return new Response("not found", { status: 404 });
    return Response.json(await state(env));
  },
  async scheduled(event, env) {
    const s = await state(env);
    if (s.mode === "off" || s.beatAgeSeconds === null) return;
    if (s.mode === "mac") {
      if (s.beatAgeSeconds * 1000 < LIMIT_MS) return;
      await env.STATE.put("mode", "aws");
    }
    await startVm(env);
  },
};
