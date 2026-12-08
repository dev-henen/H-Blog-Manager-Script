#!/usr/bin/env bash
# End-to-end test of the Penrook dashboard API through a real login session.
B=${B:-http://127.0.0.1:8000}
J=$(mktemp)
H=(-H "Origin: $B" -H "Accept: application/json")
pass=0; fail=0
check() { # name expected_code actual_code body
  if [ "$2" = "$3" ]; then pass=$((pass+1)); printf "  ok   %-38s %s\n" "$1" "$3";
  else fail=$((fail+1)); printf "  FAIL %-38s expected %s got %s :: %s\n" "$1" "$2" "$3" "$(echo "$4" | head -c 300)"; fi
}
req() { # method path [json]
  local out code
  if [ -n "$3" ]; then out=$(curl -s -b $J -c $J "${H[@]}" -H "X-CSRF-Token: $CSRF" -H "Content-Type: application/json" -X "$1" -d "$3" -w "\n%{http_code}" "$B/dashboard/api$2")
  else out=$(curl -s -b $J -c $J "${H[@]}" -H "X-CSRF-Token: $CSRF" -X "$1" -w "\n%{http_code}" "$B/dashboard/api$2"); fi
  CODE=$(echo "$out" | tail -1); BODY=$(echo "$out" | sed '$d')
}

curl -s -c $J -b $J -o /dev/null "$B/login"
code=$(curl -s -c $J -b $J -o /dev/null -w "%{http_code}" -H "Origin: $B" --data-urlencode "email=${EMAIL:-admin@webmaster.com}" --data-urlencode "password=${PW:-Penrook2026!}" --data "login=1" "$B/login")
check "login redirect" 302 "$code"
SHELL_HTML=$(curl -s -b $J -c $J "$B/dashboard")
CSRF=$(echo "$SHELL_HTML" | grep -o 'name="csrf-token" content="[^"]*"' | sed 's/.*content="//; s/"$//')
[ -n "$CSRF" ] && check "dashboard shell + csrf" ok ok || check "dashboard shell + csrf" ok missing "$SHELL_HTML"

req GET /me; check "GET /me" 200 "$CODE" "$BODY"
req GET "/stats?days=30"; check "GET /stats" 200 "$CODE" "$BODY"
req GET "/posts?per_page=5"; check "GET /posts" 200 "$CODE" "$BODY"
req POST /markdown/preview '{"content":"# Hi\n\n**bold** and a table\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n![clip](/uploads/x.mp4)\n\nhttps://www.youtube.com/watch?v=dQw4w9WgXcQ"}'
check "POST /markdown/preview" 200 "$CODE" "$BODY"
echo "$BODY" | grep -q '<video' && echo "$BODY" | grep -q 'youtube-nocookie' && echo "$BODY" | grep -q '<table' && check "markdown extras rendered" ok ok || check "markdown extras rendered" ok no "$BODY"

req POST /posts '{"title":"API test post","content":"Hello **world**","status":"draft","tags":["Testing","API"]}'
check "create draft" 201 "$CODE" "$BODY"
PID=$(echo "$BODY" | php -r '$d=json_decode(stream_get_contents(STDIN),true); echo $d["post"]["id"] ?? "";')
req PUT "/posts/$PID" '{"title":"API test post","content":"Hello **world** updated","status":"published","tags":["Testing"],"notify_subscribers":false}'
check "publish post" 200 "$CODE" "$BODY"
pub=$(curl -s -o /dev/null -w "%{http_code}" "$B/read/api-test-post"); check "published post is public" 200 "$pub"
req POST /posts '{"title":"","content":"","status":"published"}'; check "validation error" 422 "$CODE" "$BODY"
req POST "/posts/$PID/feature"; check "toggle feature" 200 "$CODE" "$BODY"
req POST /posts/bulk "{\"action\":\"draft\",\"ids\":[$PID]}"; check "bulk draft" 200 "$CODE" "$BODY"
prev=$(curl -s -b $J -o /dev/null -w "%{http_code}" "$B/preview/$PID"); check "draft preview (admin)" 200 "$prev"
anon=$(curl -s -o /dev/null -w "%{http_code}" "$B/read/api-test-post"); check "draft hidden from public" 404 "$anon"
req DELETE "/posts/$PID"; check "delete post" 200 "$CODE" "$BODY"

req GET /pages; check "GET /pages" 200 "$CODE" "$BODY"
req POST /pages '{"title":"API Page","content":"Page *body*","status":"published","show_in_menu":false}'; check "create page" 201 "$CODE" "$BODY"
GID=$(echo "$BODY" | php -r '$d=json_decode(stream_get_contents(STDIN),true); echo $d["page"]["id"] ?? "";')
req GET "/pages/$GID"; check "GET page" 200 "$CODE" "$BODY"
req DELETE "/pages/$GID"; check "delete page" 200 "$CODE" "$BODY"

# Designed pages (page designer): saved as JSON, rendered by the server, inside the theme or as a full canvas.
ROOT_DIR=$(cd "$(dirname "$0")/.." && pwd)
DESIGN=$(php -r 'echo json_encode(json_decode(file_get_contents($argv[1]), true));' "$ROOT_DIR/tests/fixtures/design-sample.json")
req POST /pages "{\"title\":\"API Design\",\"slug\":\"api-design\",\"status\":\"published\",\"show_in_menu\":false,\"layout\":\"theme\",\"design\":$DESIGN}"
check "create designed page" 201 "$CODE" "$BODY"
DID=$(echo "$BODY" | php -r '$d=json_decode(stream_get_contents(STDIN),true); echo $d["page"]["id"] ?? "";')
pub=$(curl -s "$B/p/api-design")
echo "$pub" | grep -q 'class="pd-root"' && echo "$pub" | grep -q 'class="pd-hero pd-bleed"' && echo "$pub" | grep -qi '<header\|site-header' \
  && check "designed page inside the theme" ok ok || check "designed page inside the theme" ok no "$(echo "$pub" | head -c 300)"
req GET "/pages/$DID"
echo "$BODY" | php -r '$p=json_decode(stream_get_contents(STDIN),true)["page"]; exit(is_array($p["design"]) && $p["design"]["root"]["children"][0]["id"] === "hero" && $p["layout"] === "theme" ? 0 : 1);' \
  && check "design comes back to the designer" ok ok || check "design comes back to the designer" ok no "$(echo "$BODY" | head -c 300)"
req PUT "/pages/$DID" '{"title":"API Design","slug":"api-design","status":"published","show_in_menu":false,"layout":"canvas"}'
check "save without the design keeps it" 200 "$CODE" "$BODY"
pub=$(curl -s "$B/p/api-design")
echo "$pub" | grep -q 'class="pd-root"' && ! echo "$pub" | grep -q 'class="pd-hero pd-bleed"' && echo "$pub" | grep -q '<title>API Design' \
  && check "full-canvas page" ok ok || check "full-canvas page" ok no "$(echo "$pub" | head -c 300)"
api=$(curl -s "$B/api/v1/pages/api-design")
echo "$api" | php -r '$d=json_decode(stream_get_contents(STDIN),true)["data"]; exit($d["design"] === true && $d["layout"] === "canvas" && str_contains($d["content"], "pd-root") ? 0 : 1);' \
  && check "API: page.design and layout" ok ok || check "API: page.design and layout" ok no "$(echo "$api" | head -c 200)"
req PUT "/pages/$DID" '{"title":"API Design","status":"published","design":{"version":1,"root":{"id":"root","type":"frame","style":{"bg":"red;}"}}}}'
check "unsafe design refused" 422 "$CODE" "$BODY"
req POST /pages/design/render "{\"layout\":\"theme\",\"design\":$DESIGN}"; check "render a design" 200 "$CODE" "$BODY"
c=$(curl -s -b $J -o /dev/null -w "%{http_code}" "$B/preview/page/$DID"); check "page preview (signed in)" 200 "$c"
c=$(curl -s -o /dev/null -w "%{http_code}" "$B/preview/page/$DID"); check "page preview needs login" 302 "$c"
req DELETE "/pages/$DID"; check "delete designed page" 200 "$CODE" "$BODY"
# Design library: reusable sections and layouts.
req POST /design/library "{\"kind\":\"section\",\"name\":\"API Hero\",\"design\":$DESIGN}"; check "save a section" 201 "$CODE" "$BODY"
LID=$(echo "$BODY" | php -r '$d=json_decode(stream_get_contents(STDIN),true); echo $d["item"]["id"] ?? "";')
req GET "/design/library?kind=section"
echo "$BODY" | php -r '$i=json_decode(stream_get_contents(STDIN),true)["items"]; exit(count(array_filter($i, fn ($x) => $x["name"] === "API Hero" && $x["design"]["root"]["id"] === "root")) === 1 ? 0 : 1);' \
  && check "library lists it" ok ok || check "library lists it" ok no "$(echo "$BODY" | head -c 200)"
req PUT "/design/library/$LID" "{\"name\":\"API Hero 2\",\"design\":$DESIGN}"; check "update a section" 200 "$CODE" "$BODY"
req POST /design/library "{\"kind\":\"widget\",\"name\":\"x\",\"design\":$DESIGN}"; check "unknown kind refused" 422 "$CODE" "$BODY"
req DELETE "/design/library/$LID"; check "delete a section" 200 "$CODE" "$BODY"

IMG=$(cygpath -m "$(mktemp -u).png"); printf '\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\rIDATx\x9cc\xf8\xff\xff?\x00\x05\xfe\x02\xfe\xa7V\x81\x1c\x00\x00\x00\x00IEND\xaeB`\x82' > "$IMG"
out=$(curl -s -b $J -c $J "${H[@]}" -H "X-CSRF-Token: $CSRF" -F "files[]=@$IMG;type=image/png" -w "\n%{http_code}" "$B/dashboard/api/media"); code=$(echo "$out" | tail -1)
check "upload image" 201 "$code" "$out"
MID=$(echo "$out" | sed '$d' | php -r '$d=json_decode(stream_get_contents(STDIN),true); echo $d["items"][0]["id"] ?? "";')
MURL=$(echo "$out" | sed '$d' | php -r '$d=json_decode(stream_get_contents(STDIN),true); echo $d["items"][0]["url"] ?? "";')
served=$(curl -s -o /dev/null -w "%{http_code}" "$B$MURL"); check "uploaded file served" 200 "$served"
printf '<?php echo 1;' > "$IMG.php"
out=$(curl -s -b $J -c $J "${H[@]}" -H "X-CSRF-Token: $CSRF" -F "files[]=@$IMG.php;type=image/png" -w "\n%{http_code}" "$B/dashboard/api/media"); check "reject php upload" 422 "$(echo "$out" | tail -1)" "$out"
req PUT "/media/$MID" '{"alt":"tiny"}'; check "update alt" 200 "$CODE" "$BODY"
req DELETE "/media/$MID"; check "delete media" 200 "$CODE" "$BODY"

# Image optimisation: a 3000px JPEG is scaled to media.max_width (2400) and converted to WebP
# when the server has GD/Imagick; otherwise it is stored untouched.
BIG=$(cygpath -m "$(mktemp -u).jpg")
php -d extension=gd -r '$i = imagecreatetruecolor(3000, 2000); for ($x = 0; $x < 3000; $x += 10) imagefilledrectangle($i, $x, 0, $x + 9, 1999, imagecolorallocate($i, $x % 256, ($x * 3) % 256, 120)); imagejpeg($i, $argv[1], 95);' "$BIG" 2>/dev/null
if [ -s "$BIG" ]; then
  req GET /settings; ENGINE=$(echo "$BODY" | php -r '$d=json_decode(stream_get_contents(STDIN),true); echo ($d["image_engine"] ?? "") . "|" . (!empty($d["webp"]) ? "webp" : "");')
  out=$(curl -s -b $J -c $J "${H[@]}" -H "X-CSRF-Token: $CSRF" -F "files[]=@$BIG;type=image/jpeg" -w "\n%{http_code}" "$B/dashboard/api/media"); check "upload large jpeg" 201 "$(echo "$out" | tail -1)" "$out"
  GOT=$(echo "$out" | sed '$d' | php -r '$m=json_decode(stream_get_contents(STDIN),true)["items"][0]; echo $m["width"] . "|" . $m["mime"] . "|" . $m["id"];')
  case "$ENGINE" in
    "|"*) want="3000|image/jpeg" ;;
    *"|webp") want="2400|image/webp" ;;
    *) want="2400|image/jpeg" ;;
  esac
  [ "${GOT%|*}" = "$want" ] && check "image optimised ($ENGINE)" ok ok || check "image optimised ($ENGINE)" "$want" "${GOT%|*}"
  req DELETE "/media/${GOT##*|}"
fi

# Performance tools
req GET /system/cache; check "GET /system/cache" 200 "$CODE" "$BODY"
req PUT /system/cache '{"driver":"redis","host":"127.0.0.1","port":1}'; check "bad redis rejected" 422 "$CODE" "$BODY"
req POST /system/cache/warm; check "warm cache" 200 "$CODE" "$BODY"
echo "$BODY" | php -r 'exit(json_decode(stream_get_contents(STDIN),true)["warmed"] > 0 ? 0 : 1);' && check "pages warmed" ok ok || check "pages warmed" ok none "$BODY"
ET=$(curl -s -D - -o /dev/null "$B/" | tr -d '\r' | sed -n 's/^[Ee][Tt]ag: //p')
[ -n "$ET" ] && check "ETag on cached page" ok ok || check "ETag on cached page" ok missing
nm=$(curl -s -o /dev/null -w "%{http_code}" -H "If-None-Match: $ET" "$B/"); check "304 when unchanged" 304 "$nm"
req POST /system/database/optimize; check "optimise database" 200 "$CODE" "$BODY"

# Media delivery: /uploads links are rewritten on public output only.
req PUT /settings '{"delivery.provider":"cdn","delivery.base_url":"https://cdn.example.com"}'
pub=$(curl -s "$B/api/v1/posts?per_page=20"); echo "$pub" | grep -q '"/uploads/' && check "CDN rewrite in API" ok no || check "CDN rewrite in API" ok ok
req PUT /settings '{"delivery.provider":"none"}'; check "delivery off" 200 "$CODE" "$BODY"

# Media storage: incomplete settings are refused; full S3 round trip when the Docker S3 service runs (docker/compose.test.yml).
req POST /settings/storage/test '{"storage.driver":"s3","storage.s3_endpoint":"http://127.0.0.1:58333","storage.s3_bucket":"","storage.s3_key":"","storage.s3_secret":""}'; check "incomplete S3 refused" 422 "$CODE" "$BODY"
if curl -s -o /dev/null --max-time 2 http://127.0.0.1:58333/; then
  S3='"storage.driver":"s3","storage.s3_endpoint":"http://127.0.0.1:58333","storage.s3_region":"us-east-1","storage.s3_bucket":"penrook","storage.s3_key":"penrook","storage.s3_secret":"penrook-secret","storage.s3_path_style":true,"storage.s3_prefix":"api-test"'
  req POST /settings/storage/test "{$S3}"; check "S3 storage test" 200 "$CODE" "$BODY"
  req PUT /settings "{$S3}"; check "switch to S3" 200 "$CODE" "$BODY"
  out=$(curl -s -b $J -c $J "${H[@]}" -H "X-CSRF-Token: $CSRF" -F "files[]=@$IMG;type=image/png" "$B/dashboard/api/media")
  S3URL=$(echo "$out" | php -r '$m=json_decode(stream_get_contents(STDIN),true)["items"][0]; echo $m["storage"] === "s3" ? $m["url"] : "";'); S3ID=$(echo "$out" | php -r 'echo json_decode(stream_get_contents(STDIN),true)["items"][0]["id"];')
  [ -n "$S3URL" ] && check "upload stored in S3" 200 "$(curl -s -o /dev/null -w '%{http_code}' "$S3URL")" || check "upload stored in S3" ok no "$out"
  req DELETE "/media/$S3ID"; check "S3 file deleted" 404 "$(curl -s -o /dev/null -w '%{http_code}' "$S3URL")"
  req PUT /settings '{"storage.driver":"local"}'; check "back to local storage" 200 "$CODE" "$BODY"
fi

req GET /subscribers; check "GET /subscribers" 200 "$CODE" "$BODY"
req POST /subscribers '{"emails":"a@example.com, b@example.com bad-email"}'; check "add subscribers" 200 "$CODE" "$BODY"
csv=$(curl -s -b $J "${H[@]}" "$B/dashboard/api/subscribers/export?status=all" | head -1); [ "$csv" = "email,status,subscribed_at" ] && check "export csv" ok ok || check "export csv" ok "$csv"
req GET /users; check "GET /users" 200 "$CODE" "$BODY"
req GET /settings; check "GET /settings" 200 "$CODE" "$BODY"
req PUT /settings '{"site.posts_per_page":12,"social.links":[{"name":"github","url":"https://github.com/dev-henen"}]}'; check "save settings" 200 "$CODE" "$BODY"
req PUT /settings '{"site.posts_per_page":9999}'; check "settings validation" 422 "$CODE" "$BODY"
req GET /themes; check "GET /themes" 200 "$CODE" "$BODY"

# Features that used to be site types: Recipes items with validated fields; Blog off hides posts; restore.
req GET /features; ORIG_FEATURES=$(echo "$BODY" | php -r '$d=json_decode(stream_get_contents(STDIN),true); echo implode(",", array_column(array_filter($d["items"], fn ($f) => $f["enabled"]), "id"));')
req POST /features/recipes '{"enabled":true}'; check "enable recipes" 200 "$CODE" "$BODY"
req POST /items/recipes.recipes '{"title":"Field test","content":"Soup","status":"published","fields":{"difficulty":"Impossible"}}'; check "invalid select field" 422 "$CODE" "$BODY"
echo "$BODY" | grep -q 'fields.difficulty' && check "field error keyed" ok ok || check "field error keyed" ok no "$BODY"
req POST /items/recipes.recipes '{"title":"Field test","content":"Soup","status":"published","fields":{"prep_time":"15","difficulty":"Easy","ingredients":"2 cups water\n1 onion","bogus":"x"}}'
check "create recipe with fields" 201 "$CODE" "$BODY"
FID=$(echo "$BODY" | php -r '$d=json_decode(stream_get_contents(STDIN),true); echo $d["item"]["id"] ?? "";')
echo "$BODY" | php -r '$f=json_decode(stream_get_contents(STDIN),true)["item"]["fields"]; exit(($f["prep_time"]===15 && $f["ingredients"]===["2 cups water","1 onion"] && !isset($f["bogus"])) ? 0 : 1);'   && check "fields stored + cleaned" ok ok || check "fields stored + cleaned" ok no "$BODY"
apij=$(curl -s "$B/api/v1/items/recipes.recipes/field-test")
echo "$apij" | grep -q '"difficulty":"Easy"' && check "fields in public API" ok ok || check "fields in public API" ok no "$apij"
curl -s "$B/api/v1/site" | grep -q '"recipes"' && check "features in /api/v1/site" ok ok || check "features in /api/v1/site" ok no
c=$(curl -s -o /dev/null -w "%{http_code}" "$B/recipes/field-test"); check "recipe page" 200 "$c"
req POST /features/blog '{"enabled":false}'; check "blog off" 200 "$CODE" "$BODY"
c=$(curl -s -o /dev/null -w "%{http_code}" "$B/rss.xml"); check "no RSS without blog" 404 "$c"
curl -s "$B/" | grep -q "Field test" && check "home shows recipes" ok ok || check "home shows recipes" ok no
curl -s "$B/search?q=Field" | grep -q "/recipes/field-test" && check "search finds recipe" ok ok || check "search finds recipe" ok no
req POST /features/blog '{"enabled":true}'; check "blog on" 200 "$CODE" "$BODY"
req DELETE "/items/recipes.recipes/$FID"; check "delete recipe" 200 "$CODE" "$BODY"
case ",$ORIG_FEATURES," in *,recipes,*) ;; *) req POST /features/recipes '{"enabled":false}'; check "restore recipes off" 200 "$CODE" "$BODY";; esac
code=$(curl -s -b $J -o /tmp/theme.penrook -w "%{http_code}" "${H[@]}" "$B/dashboard/api/themes/metro/export"); check "export theme .penrook" 200 "$code"
req POST /themes '{"bundle":"PENROOK-THEME 1\nname: Broken AI\n\n@@@ FILE templates/home.twig @@@\n{% if %}\n@@@ END @@@\n"}'; check "reject broken AI theme" 422 "$CODE" "$BODY"
req POST /themes '{"bundle":"PENROOK-THEME 1\nname: Tiny AI\n\n@@@ FILE templates/home.twig @@@\n<h1>{{ site.name }}</h1>{% for post in posts %}<a href=\"{{ post.url }}\">{{ post.title }}</a>{% endfor %}\n@@@ FILE theme.json @@@\n{\"name\": \"Tiny AI\", \"bundled\": true}\n@@@ FILE css/x.css @@@\nbody{}\n@@@ FILE evil.php @@@\n<?php echo 1;\n@@@ END @@@\n"}'; check "install AI theme" 201 "$CODE" "$BODY"
rt=$(curl -s -o /dev/null -w "%{http_code}" "$B/themes/tiny-ai/runtime/cookies.js"); check "runtime added to AI theme" 200 "$rt"
req GET /themes
echo "$BODY" | php -r '$t = array_values(array_filter(json_decode(stream_get_contents(STDIN), true)["items"], fn ($t) => $t["slug"] === "tiny-ai"))[0] ?? null; exit($t && !$t["protected"] ? 0 : 1);' \
  && check "AI theme not protected" ok ok || check "AI theme not protected" ok no "$BODY"
req DELETE /themes/tiny-ai; check "delete AI theme" 200 "$CODE" "$BODY"
KIT=$(curl -s -b $J "${H[@]}" "$B/dashboard/api/themes/ai-kit")
echo "$KIT" | grep -q '^PENROOK-THEME 1' && ! echo "$KIT" | grep -qE '\{\{(SITE_NAME|VERSION|SITE_TYPE|SITE_TYPE_FIELDS|SITE_TYPES|FEATURES|DEFAULT_THEME_BUNDLE)\}\}' && ! echo "$KIT" | grep -q '@@@ FILE runtime/' \
  && check "AI theme kit" ok ok || check "AI theme kit" ok bad "$(echo "$KIT" | head -c 300)"
req GET /plugins; check "GET /plugins" 200 "$CODE" "$BODY"
# Plugin settings + the bundled webhook-notify plugin, against a local receiver on :8009.
# (The receiver runs from the dev server's machine, so this needs B on localhost.)
HOOKDIR=$(mktemp -d); HOOKLOG="$HOOKDIR/hits.log"
cat > "$HOOKDIR/index.php" <<'PHP'
<?php
file_put_contents(__DIR__ . '/hits.log', json_encode([
    'event' => $_SERVER['HTTP_X_PENROOK_EVENT'] ?? '',
    'sig' => $_SERVER['HTTP_X_PENROOK_SIGNATURE'] ?? '',
    'body' => file_get_contents('php://input'),
]) . "\n", FILE_APPEND);
PHP
php -S 127.0.0.1:8009 -t "$(cygpath -m "$HOOKDIR" 2>/dev/null || echo "$HOOKDIR")" > /dev/null 2>&1 & HOOKPID=$!
req POST /plugins/webhook-notify/settings '{"url":"not a url"}'; check "plugin settings validated" 422 "$CODE" "$BODY"
req POST /plugins/webhook-notify/settings '{"url":"http://127.0.0.1:8009/","secret":"s3cret","post_published":true,"item_published":false,"subscriber_added":false}'
check "save plugin settings" 200 "$CODE" "$BODY"
req GET /plugins
echo "$BODY" | php -r '$p = array_values(array_filter(json_decode(stream_get_contents(STDIN), true)["items"], fn ($p) => $p["slug"] === "webhook-notify"))[0] ?? null; exit($p && $p["values"]["secret"] === "********" && $p["values"]["url"] === "http://127.0.0.1:8009/" && count($p["settings"]) === 5 ? 0 : 1);' \
  && check "plugin settings listed, secret masked" ok ok || check "plugin settings listed, secret masked" ok no "$BODY"
req POST /plugins/webhook-notify/settings '{"secret":"********"}'; check "masked secret kept" 200 "$CODE" "$BODY"
code=$(curl -s -b $J "${H[@]}" "$B/dashboard/api/system/backup" | grep -c 's3cret'); check "plugin secret not in backup" 0 "$code"
req POST /plugins/webhook-notify '{"enabled":true}'; check "enable webhook plugin" 200 "$CODE" "$BODY"
req POST /posts '{"title":"Webhook test post","content":"Hi","status":"published","notify_subscribers":false}'; check "publish post (webhook)" 201 "$CODE" "$BODY"
WPID=$(echo "$BODY" | php -r '$d=json_decode(stream_get_contents(STDIN),true); echo $d["post"]["id"] ?? "";')
for i in 1 2 3 4 5 6 7 8 9 10; do [ -s "$HOOKLOG" ] && break; php -r 'usleep(300000);'; done
php -r '$l = json_decode(trim((string) @file($argv[1])[0] ?? ""), true); $b = json_decode($l["body"] ?? "", true);
  exit($l && $l["event"] === "post.published" && $b["data"]["title"] === "Webhook test post" && hash_equals("sha256=" . hash_hmac("sha256", $l["body"], "s3cret"), $l["sig"]) ? 0 : 1);' "$(cygpath -m "$HOOKLOG" 2>/dev/null || echo "$HOOKLOG")" \
  && check "webhook delivered and signed" ok ok || check "webhook delivered and signed" ok no "$(cat "$HOOKLOG" 2>/dev/null)"
req DELETE "/posts/$WPID"; check "delete webhook post" 200 "$CODE" "$BODY"
req POST /plugins/webhook-notify '{"enabled":false}'; check "disable webhook plugin" 200 "$CODE" "$BODY"
req POST /plugins/webhook-notify/settings '{"url":"","secret":"","post_published":true,"item_published":true,"subscriber_added":false}'; check "clear plugin settings" 200 "$CODE" "$BODY"
kill $HOOKPID 2>/dev/null; rm -rf "$HOOKDIR"
req GET /account/sessions; check "GET sessions" 200 "$CODE" "$BODY"
req GET /system; check "GET /system" 200 "$CODE" "$BODY"
req GET /activity; check "GET /activity" 200 "$CODE" "$BODY"
req POST /system/cache/clear; check "clear cache" 200 "$CODE" "$BODY"
code=$(curl -s -b $J -o /dev/null -w "%{http_code}" "${H[@]}" "$B/dashboard/api/system/backup"); check "download backup" 200 "$code"
for a in /dashboard/assets/dashboard.css /dashboard/assets/js/app.js /dashboard/assets/js/views/posts.js; do c=$(curl -s -o /dev/null -w "%{http_code}" "$B$a?v=1"); check "asset $a" 200 "$c"; done
c=$(curl -s -o /dev/null -w "%{http_code}" "$B/dashboard/assets/../../config/config.php"); check "asset traversal blocked" 404 "$c"

# Features: turn Downloads on, add an app and a release, check pages, counted download, API; restore the setting
FWAS=$(echo "$(req GET /features; echo "$BODY")" | php -r '$d=json_decode(stream_get_contents(STDIN),true); foreach ($d["items"] as $f) if ($f["id"]==="downloads") echo $f["enabled"]?"1":"0";')
req POST /features/downloads '{"enabled":true}'; check "enable downloads" 200 "$CODE" "$BODY"
req POST /items/downloads.apps '{"title":"API Test App","status":"published","content":"An **app**.","fields":{"license":"Free"}}'; check "create app" 201 "$CODE" "$BODY"
AID=$(echo "$BODY" | php -r '$d=json_decode(stream_get_contents(STDIN),true); echo $d["item"]["id"] ?? "";')
req POST /items/downloads.releases "{\"status\":\"published\",\"fields\":{\"app\":$AID,\"version\":\"9.9\",\"platform\":\"Linux\",\"external_url\":\"https://example.com/app.tar.gz\"}}"; check "create release" 201 "$CODE" "$BODY"
RID=$(echo "$BODY" | php -r '$d=json_decode(stream_get_contents(STDIN),true); echo $d["item"]["id"] ?? "";')
echo "$BODY" | grep -q '"title":"9.9 Linux"' && check "release title from fields" ok ok || check "release title from fields" ok no "$BODY"
req POST /items/downloads.releases '{"status":"published","fields":{"version":"1","platform":"Nope"}}'; check "release validation" 422 "$CODE" "$BODY"
req DELETE "/items/downloads.apps/$AID"; check "app with releases kept" 422 "$CODE" "$BODY"
c=$(curl -s -o /dev/null -w "%{http_code}" "$B/downloads/api-test-app"); check "app page public" 200 "$c"
loc=$(curl -s -o /dev/null -w "%{http_code} %{redirect_url}" "$B/downloads/api-test-app/get/$RID"); check "counted download redirect" "302 https://example.com/app.tar.gz" "$loc"
c=$(curl -s "$B/api/v1/items/downloads.apps/api-test-app" | grep -c '"counter":1'); check "download counted (API)" 1 "$c"
req GET "/items/downloads.releases?parent=$AID"; check "list releases of app" 200 "$CODE" "$BODY"
req DELETE "/items/downloads.releases/$RID"; check "delete release" 200 "$CODE" "$BODY"
req DELETE "/items/downloads.apps/$AID"; check "delete app" 200 "$CODE" "$BODY"
[ "$FWAS" = "1" ] || { req POST /features/downloads '{"enabled":false}'; check "restore downloads off" 200 "$CODE" "$BODY"; }

# Menus: save a custom header link, see it on the site, restore
req GET /menus; check "GET /menus" 200 "$CODE" "$BODY"
MENUS_BEFORE=$(echo "$BODY" | php -r '$d=json_decode(stream_get_contents(STDIN),true); echo json_encode(["items"=>$d["items"]]);')
req PUT /menus '{"items":[{"key":"custom","title":"","url":"nope","header":true}]}'; check "menu validation" 422 "$CODE" "$BODY"
req PUT /menus '{"items":[{"key":"home","header":true,"footer":true},{"key":"custom","title":"API Shop","url":"https://example.com/shop","header":true,"footer":false}]}'; check "save menus" 200 "$CODE" "$BODY"
curl -s "$B/" | grep -q 'href="https://example.com/shop"' && check "custom link in header" ok ok || check "custom link in header" ok no
req PUT /menus "$MENUS_BEFORE"; check "restore menus" 200 "$CODE" "$BODY"

# CSRF: missing token must be rejected
out=$(curl -s -b $J "${H[@]}" -H "Content-Type: application/json" -X POST -d '{"title":"x"}' -w "\n%{http_code}" "$B/dashboard/api/posts"); check "csrf required" 419 "$(echo "$out" | tail -1)" "$out"
# Logged-out API call
c=$(curl -s -o /dev/null -w "%{http_code}" -H "Accept: application/json" "$B/dashboard/api/me"); check "api needs login" 401 "$c"

# Newsletter sign-up from a headless front end listed in api.cors_origins.
req GET /settings; OLD_CORS=$(echo "$BODY" | php -r 'echo json_decode(stream_get_contents(STDIN), true)["settings"]["api.cors_origins"] ?? "";')
req PUT /settings '{"api.cors_origins":"https://front.example"}'; check "list a front end origin" 200 "$CODE" "$BODY"
out=$(curl -s -D - -H "Origin: https://front.example" --data "email=cors-check@example.com" "$B/subscribe")
echo "$out" | grep -qi '^access-control-allow-origin: https://front.example' && echo "$out" | grep -q '"ok":true' \
  && check "cross-site sign-up (listed)" ok ok || check "cross-site sign-up (listed)" ok no "$out"
c=$(curl -s -o /dev/null -w "%{http_code}" -H "Origin: https://front.example" --data "email=bad" "$B/subscribe"); check "cross-site sign-up validated" 422 "$c"
c=$(curl -s -o /dev/null -w "%{http_code}" -H "Origin: https://evil.example" --data "email=x@example.com" "$B/subscribe"); check "cross-site sign-up (unlisted)" 419 "$c"
out=$(curl -s -D - -o /dev/null -X OPTIONS -H "Origin: https://front.example" -H "Access-Control-Request-Method: POST" "$B/subscribe")
echo "$out" | grep -q ' 204' && echo "$out" | grep -qi '^access-control-allow-methods: POST' && check "sign-up preflight" ok ok || check "sign-up preflight" ok no "$out"
req GET "/subscribers?q=cors-check"; SID=$(echo "$BODY" | php -r '$d=json_decode(stream_get_contents(STDIN),true); foreach(($d["items"]??$d["data"]??[]) as $s) if(($s["email"]??"")==="cors-check@example.com") echo $s["id"];')
[ -n "$SID" ] && req DELETE "/subscribers/$SID"; check "remove cross-site subscriber" 200 "$CODE" "$BODY"
req PUT /settings "$(php -r 'echo json_encode(["api.cors_origins" => $argv[1]]);' "$OLD_CORS")"; check "restore api origins" 200 "$CODE" "$BODY"

# Engine contract: shared/contract/routes.json matches the router (run from the repo root).
ROOT=$(cd "$(dirname "$0")/.." && pwd)
php "$ROOT/engines/php/bin/penrook" contract:routes --check > /dev/null 2>&1 && check "route contract up to date" ok ok || check "route contract up to date" ok stale

echo "passed=$pass failed=$fail"
rm -f "$J" "$IMG" "$IMG.php"
