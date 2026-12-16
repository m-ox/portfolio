export const prerender = false;

if (process.env.NODE_ENV !== 'production') {
  import('dotenv').then(dotenv => dotenv.config());
}

export async function GET() {
  try {
    const signal = AbortSignal.timeout(25_000);
    const res = await fetch("https://api.github.com/user/repos?per_page=100", {
      signal,
      headers: {
        Authorization: `token ${process.env.GITHUB_TOKEN}`,
        "User-Agent": "astro-app",
      },
    });

    if (!res.ok) {
      return new Response(JSON.stringify({ error: "GitHub API error", status: res.status }), {
        status: res.status,
        headers: { "Content-Type": "application/json" },
      });
    }

    const repos = (await res.json()).filter(
      (repo: { visibility: string }) => repo.visibility === "public",
    );

    // Preprocessing
    const totalRepos = repos.length;
    const totalStars = repos.reduce((sum: any, repo: { stargazers_count: any; }) => sum + (repo.stargazers_count || 0), 0);
    const totalForks = repos.reduce((sum: any, repo: { forks_count: any; }) => sum + (repo.forks_count || 0), 0);
    const commitMessages: string[] = [];

    let complete = true;
    const batchSize = 4;
    for (let index = 0; index < repos.length; index += batchSize) {
      const commitsByRepo = await Promise.all(
        repos.slice(index, index + batchSize).map(async (repo: { commits_url: string }) => {
          const response = await fetch(repo.commits_url.replace("{/sha}", ""), {
            signal,
            headers: {
              Authorization: `token ${process.env.GITHUB_TOKEN}`,
              "User-Agent": "astro-app",
            },
          });

          if (response.status === 409) return []; // Empty repository.
          if (!response.ok) {
            complete = false;
            return [];
          }
          return response.json();
        }),
      );

      for (const commit of commitsByRepo.flat()) {
        if (commit?.commit?.message) commitMessages.push(commit.commit.message);
      }
    }

    const totalCommits = commitMessages.length;
    const mostCommonFirstWord = (() => {
      const counts: Record<string, number> = {};
      for (const msg of commitMessages) {
        const word = msg.split(" ")[0].toLowerCase();
        if (!word) continue;
        counts[word] = (counts[word] || 0) + 1;
      }
      return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || "";
    })();

    const averageLength =
      commitMessages.reduce((sum, msg) => sum + msg.length, 0) /
      (commitMessages.length || 1);

    const longestMessage =
      commitMessages.sort((a, b) => b.length - a.length)[0] || "";

    const stats = {
      totalCommits,
      mostCommonFirstWord,
      averageLength,
      longestMessage,
      totalRepos,
      totalStars,
      totalForks,
    };

    const headers = new Headers({ "Content-Type": "application/json" });
    if (complete) {
      headers.set("Vercel-CDN-Cache-Control", "public, s-maxage=300, stale-while-revalidate=3600");
    }

    return new Response(JSON.stringify(stats), {
      status: 200,
      headers,
    });

  } catch (e: any) {
    return new Response(JSON.stringify({ error: e.message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}
