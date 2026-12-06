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
code=$(curl -s -c $J -b $J -o /dev/null -w "%{http_code}" -H "Origin: $B" --data-urlencode "email=admin@webmaster.com" --data-urlencode "password=${PW:-Penrook2026!}" --data "login=1" "$B/login")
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

req GET /subscribers; check "GET /subscribers" 200 "$CODE" "$BODY"
req POST /subscribers '{"emails":"a@example.com, b@example.com bad-email"}'; check "add subscribers" 200 "$CODE" "$BODY"
csv=$(curl -s -b $J "${H[@]}" "$B/dashboard/api/subscribers/export?status=all" | head -1); [ "$csv" = "email,status,subscribed_at" ] && check "export csv" ok ok || check "export csv" ok "$csv"
req GET /users; check "GET /users" 200 "$CODE" "$BODY"
req GET /settings; check "GET /settings" 200 "$CODE" "$BODY"
req PUT /settings '{"site.posts_per_page":12,"social.links":[{"name":"github","url":"https://github.com/dev-henen"}]}'; check "save settings" 200 "$CODE" "$BODY"
req PUT /settings '{"site.posts_per_page":9999}'; check "settings validation" 422 "$CODE" "$BODY"
req GET /themes; check "GET /themes" 200 "$CODE" "$BODY"
code=$(curl -s -b $J -o /tmp/theme.penrook -w "%{http_code}" "${H[@]}" "$B/dashboard/api/themes/metro/export"); check "export theme .penrook" 200 "$code"
req POST /themes '{"bundle":"PENROOK-THEME 1\nname: Broken AI\n\n@@@ FILE templates/home.twig @@@\n{% if %}\n@@@ END @@@\n"}'; check "reject broken AI theme" 422 "$CODE" "$BODY"
req POST /themes '{"bundle":"PENROOK-THEME 1\nname: Tiny AI\n\n@@@ FILE templates/home.twig @@@\n<h1>{{ site.name }}</h1>{% for post in posts %}<a href=\"{{ post.url }}\">{{ post.title }}</a>{% endfor %}\n@@@ FILE css/x.css @@@\nbody{}\n@@@ FILE evil.php @@@\n<?php echo 1;\n@@@ END @@@\n"}'; check "install AI theme" 201 "$CODE" "$BODY"
req DELETE /themes/tiny-ai; check "delete AI theme" 200 "$CODE" "$BODY"
req GET /plugins; check "GET /plugins" 200 "$CODE" "$BODY"
req GET /account/sessions; check "GET sessions" 200 "$CODE" "$BODY"
req GET /system; check "GET /system" 200 "$CODE" "$BODY"
req GET /activity; check "GET /activity" 200 "$CODE" "$BODY"
req POST /system/cache/clear; check "clear cache" 200 "$CODE" "$BODY"
code=$(curl -s -b $J -o /dev/null -w "%{http_code}" "${H[@]}" "$B/dashboard/api/system/backup"); check "download backup" 200 "$code"
for a in /dashboard/assets/dashboard.css /dashboard/assets/js/app.js /dashboard/assets/js/views/posts.js; do c=$(curl -s -o /dev/null -w "%{http_code}" "$B$a?v=1"); check "asset $a" 200 "$c"; done
c=$(curl -s -o /dev/null -w "%{http_code}" "$B/dashboard/assets/../../config/config.php"); check "asset traversal blocked" 404 "$c"

# CSRF: missing token must be rejected
out=$(curl -s -b $J "${H[@]}" -H "Content-Type: application/json" -X POST -d '{"title":"x"}' -w "\n%{http_code}" "$B/dashboard/api/posts"); check "csrf required" 419 "$(echo "$out" | tail -1)" "$out"
# Logged-out API call
c=$(curl -s -o /dev/null -w "%{http_code}" -H "Accept: application/json" "$B/dashboard/api/me"); check "api needs login" 401 "$c"

echo "passed=$pass failed=$fail"
rm -f "$J" "$IMG" "$IMG.php"
