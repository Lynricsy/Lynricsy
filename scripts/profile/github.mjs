/**
 * 从 GitHub 取主页需要的全部事实。
 *
 * 只有规则，没有任何仓库名：换了作品，页面自己会变。私有仓库与草稿发布不进数据。
 */

const DAY = 864e5;
const UTC_OFFSET = 8 * 36e5; // 提交与发布的时刻按东八区统计
const FEATURED = 4;
const CONCURRENCY = 6;

const localIso = (time) => new Date(Date.parse(time) + UTC_OFFSET).toISOString();
const sum = (list) => list.reduce((a, b) => a + b, 0);

export async function fetchProfile(login, token) {
  const request = client(login, token);
  const { user, repos } = await fetchRepos(request, login);
  const { years, lastYear } = await fetchCalendar(request, login, user.createdAt);

  const today = lastYear.at(-1).date;
  const dayIndex = new Map(lastYear.map((d, i) => [d.date, i]));
  const since = new Date(Date.now() - 365 * DAY).toISOString();
  const active = repos.filter((r) => r.pushedAt >= since);

  const hours = Array(24).fill(0);
  const commits = new Map();
  await pool(active, async (repo) => {
    const perDay = new Map();
    for await (const time of commitTimes(request, login, repo.name, user.id, since)) {
      const local = localIso(time);
      hours[Number(local.slice(11, 13))]++;
      const day = dayIndex.get(local.slice(0, 10));
      if (day !== undefined) perDay.set(day, (perDay.get(day) ?? 0) + 1);
    }
    commits.set(repo.name, perDay);
  });

  const releases = new Map();
  await pool(repos, async (repo) => releases.set(repo.name, await publishedReleases(request, login, repo)));

  // 代表作：近一年有推送、未归档，按 star 排；同分时最近推送的在前
  const featured = active
    .filter((r) => !r.isArchived)
    .sort((a, b) => b.stargazerCount - a.stargazerCount || b.pushedAt.localeCompare(a.pushedAt))
    .slice(0, FEATURED);

  return {
    today,
    user: { name: user.name ?? user.login, login: user.login },
    stars: sum(repos.map((r) => r.stargazerCount)),
    releases: sum([...releases.values()].map((list) => list.length)),
    /** [{ year, days: 每天的贡献 }]，从第一个有贡献的年份到今天 */
    years: years.map((y) => ({ year: y.year, days: y.days.filter((d) => d.date <= today).map((d) => d.contributionCount) })),
    /** 近一年每天的日期；仓库的 days、releaseDays 都是它的下标 */
    dates: lastYear.map((d) => d.date),
    hours,
    featured: await Promise.all(featured.map(async (r) => ({ name: r.name, summary: await summary(request, r) }))),
    repos: repos
      .map((r) => {
        const perDay = [...(commits.get(r.name) ?? [])];
        const published = releases.get(r.name);
        return {
          name: r.name,
          url: r.url,
          language: r.primaryLanguage?.name ?? null,
          color: r.primaryLanguage?.color ?? null,
          stars: r.stargazerCount,
          commits: sum(perDay.map(([, n]) => n)),
          days: perDay,
          latest: published[0] ? { tag: published[0].tagName, date: localIso(published[0].publishedAt).slice(0, 10) } : null,
          releaseDays: published.map((x) => dayIndex.get(localIso(x.publishedAt).slice(0, 10))).filter((d) => d !== undefined),
        };
      })
      .sort((a, b) => b.commits - a.commits || b.stars - a.stars),
  };
}

/** 一天要翻一百多页，偶发的网关错误值得重试；查询本身的错误直接抛出。 */
function client(login, token) {
  const headers = { authorization: `bearer ${token}`, "user-agent": `${login}-profile-builder` };
  async function send(url, init) {
    for (let attempt = 1; ; attempt++) {
      let failure;
      try {
        const res = await fetch(url, { ...init, headers: { ...headers, ...init?.headers } });
        if (res.status < 500) return res;
        failure = new Error(`GitHub HTTP ${res.status}：${url}`);
      } catch (error) {
        failure = error;
      }
      if (attempt === 4) throw failure;
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
    }
  }
  return {
    async graphql(query, variables) {
      const res = await send("https://api.github.com/graphql", { method: "POST", body: JSON.stringify({ query, variables }) });
      const body = await res.json();
      if (!res.ok || body.errors?.length) throw new Error(`GraphQL HTTP ${res.status}：${JSON.stringify(body.errors ?? body).slice(0, 400)}`);
      return body.data;
    },
    /** 仓库 README 原文；没有 README 时返回 null。 */
    async readme(name) {
      const res = await send(`https://api.github.com/repos/${login}/${name}/readme`, { headers: { accept: "application/vnd.github.raw+json" } });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`README HTTP ${res.status}：${name}`);
      return res.text();
    },
  };
}

async function pool(items, work) {
  const queue = [...items];
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    for (let item; (item = queue.shift()); ) await work(item);
  }));
}

const RELEASES = "releases(first:100,after:$releases,orderBy:{field:CREATED_AT,direction:DESC}){pageInfo{hasNextPage endCursor} nodes{tagName publishedAt isDraft}}";

/** 全部公开、非 fork 的自有仓库，主页仓库自身除外。 */
async function fetchRepos({ graphql }, login) {
  const repos = [];
  let user;
  for (let cursor = null; ; ) {
    const page = (await graphql(
      `query($login:String!,$cursor:String,$releases:String){user(login:$login){
        id name login createdAt
        repositories(first:50,after:$cursor,ownerAffiliations:OWNER,isFork:false,privacy:PUBLIC){
          pageInfo{hasNextPage endCursor}
          nodes{name url description stargazerCount pushedAt isArchived primaryLanguage{name color} ${RELEASES}}}}}`,
      { login, cursor },
    )).user;
    user ??= page;
    repos.push(...page.repositories.nodes);
    if (!page.repositories.pageInfo.hasNextPage) break;
    cursor = page.repositories.pageInfo.endCursor;
  }
  return { user, repos: repos.filter((r) => r.name.toLowerCase() !== login.toLowerCase()) };
}

async function fetchCalendar({ graphql }, login, createdAt) {
  const first = Number(createdAt.slice(0, 4));
  const count = new Date().getUTCFullYear() - first + 1;
  const days = "contributionCalendar{weeks{contributionDays{date contributionCount}}}";
  const fields = Array.from({ length: count }, (_, i) => first + i)
    .map((y) => `y${y}:contributionsCollection(from:"${y}-01-01T00:00:00Z",to:"${y}-12-31T23:59:59Z"){${days}}`);
  const { user } = await graphql(`query($login:String!){user(login:$login){last:contributionsCollection{${days}} ${fields.join(" ")}}}`, { login });
  const flat = (c) => c.contributionCalendar.weeks.flatMap((w) => w.contributionDays);
  const years = Object.entries(user)
    .filter(([key]) => /^y\d+$/.test(key))
    .map(([key, c]) => ({ year: Number(key.slice(1)), days: flat(c) }));
  const start = years.findIndex((y) => y.days.some((d) => d.contributionCount));
  if (start < 0) throw new Error("没有任何贡献记录，拒绝生成空主页");
  return { years: years.slice(start), lastYear: flat(user.last) };
}

/** 自己在默认分支上的提交时刻。 */
async function* commitTimes({ graphql }, login, name, id, since) {
  for (let cursor = null; ; ) {
    const { repository } = await graphql(
      `query($login:String!,$name:String!,$id:ID!,$since:GitTimestamp!,$cursor:String){repository(owner:$login,name:$name){
        defaultBranchRef{target{... on Commit{history(first:100,after:$cursor,since:$since,author:{id:$id}){pageInfo{hasNextPage endCursor} nodes{authoredDate}}}}}}}`,
      { login, name, id, since, cursor },
    );
    if (!repository.defaultBranchRef) return; // 空仓库
    const { nodes, pageInfo } = repository.defaultBranchRef.target.history;
    for (const node of nodes) yield node.authoredDate;
    if (!pageInfo.hasNextPage) return;
    cursor = pageInfo.endCursor;
  }
}

/** 已发布的版本，最新在前。草稿只有所有者看得到，不能算进公开数字。 */
async function publishedReleases({ graphql }, login, repo) {
  const all = [...repo.releases.nodes];
  for (let page = repo.releases.pageInfo; page.hasNextPage; ) {
    const { repository } = await graphql(
      `query($login:String!,$name:String!,$releases:String){repository(owner:$login,name:$name){${RELEASES}}}`,
      { login, name: repo.name, releases: page.endCursor },
    );
    all.push(...repository.releases.nodes);
    page = repository.releases.pageInfo;
  }
  return all.filter((r) => !r.isDraft).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

/** 仓库简介；缺失时取 README 第一段正文的第一句，再没有就返回 null。 */
async function summary({ readme }, repo) {
  const text = repo.description || firstSentence(await readme(repo.name));
  if (!text) return null;
  // 仓库名已经在标题里，去掉开头的重复；破折号换成逗号
  const name = repo.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`^${name}\\s*(是|——|[—–:：-])\\s*`, "i"), "").replace(/\s*[—–]+\s*/g, "，").trim();
}

function firstSentence(markdown) {
  const line = markdown
    ?.replace(/```[\s\S]*?```/g, "")
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.length > 8 && !/^([#<>|]|[-*=]\s|!\[|\[!\[|---|===)/.test(l));
  const plain = line?.replace(/<[^>]+>/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*`_]/g, "");
  return plain?.match(/^.*?[。！？]|^.*?[.!?](?=\s|$)/)?.[0] ?? plain;
}
