
const crypto = require("crypto");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const origin = req.headers.origin;
  const allowedOrigin = process.env.SITE_ORIGIN;

  if (!allowedOrigin || origin !== allowedOrigin) {
    return res.status(403).json({ error: "Origin not allowed" });
  }

  const password = req.body?.adminPassword;
  const expectedPassword = process.env.ADMIN_PASSWORD;

  if (
    typeof password !== "string" ||
    typeof expectedPassword !== "string" ||
    !expectedPassword
  ) {
    return res.status(401).json({ error: "Invalid admin credentials" });
  }

  const supplied = Buffer.from(password);
  const expected = Buffer.from(expectedPassword);

  if (
    supplied.length !== expected.length ||
    !crypto.timingSafeEqual(supplied, expected)
  ) {
    return res.status(401).json({ error: "Invalid admin credentials" });
  }

  const videos = req.body?.videos;

  if (!Array.isArray(videos) || videos.length > 500) {
    return res.status(400).json({ error: "Invalid videos list" });
  }

  const allowedTypes = ["live", "highlight", "full"];
  const allowedSports = [
    "Cricket", "Football", "Basketball",
    "Tennis", "Hockey", "Other"
  ];

  const cleanVideos = [];

  for (const video of videos) {
    if (!video || typeof video !== "object") {
      return res.status(400).json({ error: "Invalid video entry" });
    }

    const { id, title, sport, type, url, thumbnail, date } = video;

    if (
      typeof id !== "string" || !/^video-[a-zA-Z0-9-]{1,80}$/.test(id) ||
      typeof title !== "string" || !title.trim() || title.length > 120 ||
      !allowedSports.includes(sport) ||
      !allowedTypes.includes(type) ||
      typeof url !== "string" || url.length > 2000 ||
      (thumbnail !== undefined && typeof thumbnail !== "string") ||
      (date !== undefined && typeof date !== "string")
    ) {
      return res.status(400).json({ error: "Invalid video details" });
    }

    try {
      const parsed = new URL(url);
      const host = parsed.hostname.toLowerCase();
      const isYoutube =
        host === "youtube.com" ||
        host.endsWith(".youtube.com") ||
        host === "youtu.be";
      const isMp4 = parsed.pathname.toLowerCase().endsWith(".mp4");

      if (parsed.protocol !== "https:" || (!isYoutube && !isMp4)) {
        return res.status(400).json({ error: "Unsupported video URL" });
      }

      if (thumbnail) {
        const imageUrl = new URL(thumbnail);
        if (imageUrl.protocol !== "https:") {
          return res.status(400).json({ error: "Invalid thumbnail URL" });
        }
      }
    } catch {
      return res.status(400).json({ error: "Invalid URL" });
    }

    cleanVideos.push({
      id,
      title: title.trim(),
      sport,
      type,
      url,
      thumbnail: thumbnail || "",
      date: date || ""
    });
  }

  if (new Set(cleanVideos.map(v => v.id)).size !== cleanVideos.length) {
    return res.status(400).json({ error: "Duplicate video IDs" });
  }

  const token = process.env.GITHUB_TOKEN;
  const owner = process.env.GITHUB_OWNER;
  const repo = process.env.GITHUB_REPO;
  const branch = process.env.GITHUB_BRANCH || "main";

  if (!token || !owner || !repo) {
    return res.status(500).json({ error: "Server configuration incomplete" });
  }

  const path = "data/videos.json";
  const apiUrl =
    `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;

  try {
    const headers = {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    };

    const currentResponse = await fetch(
      `${apiUrl}?ref=${encodeURIComponent(branch)}`,
      { headers }
    );

    let sha;

    if (currentResponse.ok) {
      const current = await currentResponse.json();
      sha = current.sha;
    } else if (currentResponse.status !== 404) {
      throw new Error("Could not read the current video database");
    }

    const content = Buffer.from(
      JSON.stringify({ videos: cleanVideos }, null, 2)
    ).toString("base64");

    const updateResponse = await fetch(apiUrl, {
      method: "PUT",
      headers: {
        ...headers,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        message: "Update SPORTSOFFICIAL007 PLAY videos",
        content,
        branch,
        ...(sha ? { sha } : {})
      })
    });

    if (!updateResponse.ok) {
      throw new Error("GitHub rejected the database update");
    }

    return res.status(200).json({
      success: true,
      message: "Videos published successfully"
    });

  } catch (error) {
    console.error("Publish error:", error.message);
    return res.status(500).json({ error: "Publishing failed" });
  }
};
