const WORKFLOW = 'https://api.github.com/repos/TGthms/duskline/actions/workflows/map-tiles.yml/dispatches';

export async function dispatchPublisher(token, fetcher = fetch) {
  if (!token) throw new Error('Map publisher credential is missing');
  const response = await fetcher(WORKFLOW, {
    method: 'POST',
    headers: {
      'Accept': 'application/vnd.github+json',
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'duskline-map-publisher',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: JSON.stringify({ ref: 'main' }),
  });
  if (!response.ok) throw new Error(`Map publisher dispatch failed: ${response.status}`);
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(dispatchPublisher(env.GITHUB_ACTIONS_TOKEN));
  },
};
