// LinkedIn Feed Filter: Remove posts containing <a> with a matching name

const CSV_FILENAME = "Indian_Names.csv";

// Utility: Get extension runtime for resource loading
function getExtensionRuntime() {
  if (typeof chrome !== "undefined" && chrome.runtime) return chrome;
  if (typeof browser !== "undefined" && browser.runtime) return browser;
  return null;
}

// Load names from CSV file bundled with the extension
async function loadNamesFromCsv() {
  const extensionRuntime = getExtensionRuntime();
  if (
    !extensionRuntime ||
    !extensionRuntime.runtime ||
    !extensionRuntime.runtime.getURL
  ) {
    console.error("LinkedIn Feed Filter: Extension runtime not detected.");
    return [];
  }
  const url = extensionRuntime.runtime.getURL(CSV_FILENAME);
  try {
    const resp = await fetch(url, { cache: "no-store" });
    if (!resp.ok)
      throw new Error(`Fetch failed: ${resp.status} ${resp.statusText}`);
    const text = await resp.text();
    if (!text.trim()) return [];
    const lines = text.split(/\r?\n/);
    const names = [];
    for (let raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      const cols = line.split(",").map((c) =>
        c
          .trim()
          .replace(/^"(.*)"$/, "$1")
          .replace(/^'(.*)'$/, "$1"),
      );
      // Use the first column with a letter, or the last column
      const letterCol = cols.find((c) => /\p{L}/u.test(c));
      let candidate =
        letterCol !== undefined
          ? letterCol
          : cols.length
            ? cols[cols.length - 1]
            : "";
      candidate = candidate.trim();
      if (!candidate || /^[\d\s]+$/.test(candidate)) continue;
      names.push(candidate);
    }
    return names;
  } catch (err) {
    console.error("LinkedIn Feed Filter: Failed to load names CSV:", err);
    return [];
  }
}

// Build a Set for fast name matching (case-insensitive)
function buildNameSet(names) {
  const set = new Set(names.map((n) => n.trim().toLowerCase()).filter(Boolean));
  console.info(
    "[LinkedIn Feed Filter] Name set built with",
    set.size,
    "names. Example:",
    Array.from(set).slice(0, 5),
  );
  return set;
}

// For a given LinkedIn post container, extract the author name and check if it matches the DB (partial/word match)
function postHasMatchingAuthor(post, nameSet) {
  // Only process posts from individual members or activities, not companies, aggregates, or aggregated updates
  const urn = post.getAttribute("data-urn");
  if (
    !urn ||
    (!urn.startsWith("urn:li:member:") && !urn.startsWith("urn:li:activity:"))
  ) {
    console.debug(
      "[LinkedIn Feed Filter] Skipping non-member/non-activity post",
      urn,
    );
    return false;
  }
  if (post.classList.contains("feed-shared-update-v2--aggregated")) {
    console.debug("[LinkedIn Feed Filter] Skipping aggregated post");
    return false;
  }

  // Try to find the author name in the post container
  // Typical selector: .update-components-actor__title span[aria-hidden="true"]
  let name = null;
  const titleSpan = post.querySelector(
    '.update-components-actor__title span[aria-hidden="true"]',
  );
  if (titleSpan && titleSpan.textContent) {
    name = titleSpan.textContent.trim();
  } else {
    // Fallback: try .update-components-actor__title span, or aria-label on actor link
    const fallbackSpan = post.querySelector(
      ".update-components-actor__title span",
    );
    if (fallbackSpan && fallbackSpan.textContent) {
      name = fallbackSpan.textContent.trim();
    } else {
      const actorLink = post.querySelector(
        ".update-components-actor__meta-link[aria-label]",
      );
      if (actorLink) {
        // Try to extract the name from the aria-label (usually starts with "View: NAME")
        const label = actorLink.getAttribute("aria-label");
        if (label) {
          // Try to extract the name after "View:" or "View "
          const match = label.match(/View:?\s*([^\n•]+)/i);
          if (match && match[1]) {
            name = match[1].trim();
          }
        }
      }
    }
  }
  // Additional fallback: try the entire title div text
  if (!name) {
    const titleDiv = post.querySelector(".update-components-actor__title");
    if (titleDiv) {
      name = titleDiv.innerText.trim();
    }
  }
  if (!name) {
    console.debug("[LinkedIn Feed Filter] No author name found in post", post);
    return false;
  }
  const norm = name.toLowerCase();
  // Partial/word match: split author name into words, check if any word is in nameSet
  const words = norm.split(/\s+/);
  let match = false;
  let matchedWord = null;
  for (const word of words) {
    if (nameSet.has(word)) {
      match = true;
      matchedWord = word;
      break;
    }
  }
  console.debug(
    "[LinkedIn Feed Filter] Author extracted:",
    name,
    "| Normalized:",
    norm,
    "| Words:",
    words,
    "| Partial Match:",
    match,
    matchedWord ? "| Matched word: " + matchedWord : "",
  );
  return match;
}

// Remove the post container
function handlePost(post) {
  // Remove from DOM
  if (post.parentNode) {
    post.parentNode.removeChild(post);
    console.info("[LinkedIn Feed Filter] Removed post", post);
  }
}

// Find all LinkedIn post containers in the main feed
function findPostContainersInFeed() {
  // LinkedIn feed main container selectors
  const feedSelectors = [
    "main", // usually the main feed container
    '[role="main"]',
    ".scaffold-finite-scroll__content", // LinkedIn feed class
    ".core-rail", // fallback
  ];
  let feed = null;
  for (const sel of feedSelectors) {
    feed = document.querySelector(sel);
    if (feed) {
      console.debug(
        "[LinkedIn Feed Filter] Feed container found with selector:",
        sel,
        feed,
      );
      break;
    }
  }
  if (!feed) {
    feed = document.body; // fallback
    console.warn(
      "[LinkedIn Feed Filter] No main feed container found, using document.body as fallback.",
    );
  }
  // Find all LinkedIn post containers (.feed-shared-update-v2)
  const posts = feed.querySelectorAll("div.feed-shared-update-v2");
  console.info(
    "[LinkedIn Feed Filter] Found",
    posts.length,
    "LinkedIn post containers in feed.",
  );
  return posts;
}

// Scan the feed for LinkedIn post containers with matching author and act accordingly
function scanAndFilter(nameSet) {
  const posts = findPostContainersInFeed();
  let affected = 0;
  for (const post of posts) {
    if (postHasMatchingAuthor(post, nameSet)) {
      handlePost(post);
      affected++;
    }
  }
  console.info(
    "[LinkedIn Feed Filter] scanAndFilter: affected",
    affected,
    "post(s).",
  );
  return affected;
}

// Observe for dynamic content (LinkedIn SPA)
function observeFeed(nameSet) {
  const feed = document.querySelector("main") || document.body;
  const observer = new MutationObserver(() => {
    scanAndFilter(nameSet);
  });
  observer.observe(feed, { childList: true, subtree: true });
}

// Main initialization
async function init() {
  // Only run on LinkedIn
  if (!/(\.|^)linkedin\.com$/.test(location.hostname || "")) return;
  const names = await loadNamesFromCsv();
  if (!names.length) {
    console.warn("LinkedIn Feed Filter: No names loaded, aborting.");
    return;
  }
  const nameSet = buildNameSet(names);
  scanAndFilter(nameSet);
  observeFeed(nameSet);
  // Expose helper for manual rescanning
  window.__linkedinFeedFilter = {
    names,
    rescan: () => scanAndFilter(nameSet),
  };
}

init().catch((err) => console.error("LinkedIn Feed Filter: init failed:", err));
