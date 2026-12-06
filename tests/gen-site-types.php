<?php
// Generates shared/site-types/*.json from one compact definition.
// Field types: text, textarea, number, url, date, datetime, select, list, bool, media, gallery

$f = fn (string $key, string $label, string $type = 'text', array $extra = []) => ['key' => $key, 'label' => $label, 'type' => $type] + $extra;
$about = fn (string $what) => ['title' => 'About', 'slug' => 'about', 'content' => "## About us\n\n$what Edit this page in **Dashboard → Pages**."];
$contact = ['title' => 'Contact', 'slug' => 'contact', 'content' => "## Contact\n\nTell visitors how to reach you: email, phone, social links or a map."];

$types = [
    'blog' => ['Blog', 'pen', 'A classic blog: articles, tags, comments-free reading and a newsletter.', ['Post', 'Posts'], [], [$about('Introduce yourself and what you write about.'), $contact], ['default', 'metro', 'lumen']],
    'personal' => ['Personal site', 'user', 'A home on the web: about you, your writing and your links.', ['Note', 'Notes'], [], [$about('Who you are, what you do and what you care about.'), ['title' => 'Now', 'slug' => 'now', 'content' => "## What I'm doing now\n\nA short list of what you are focused on this month."], $contact], ['default', 'lumen']],
    'magazine' => ['Magazine', 'newspaper', 'An online magazine with sections, standfirsts and featured stories.', ['Story', 'Stories'], [
        $f('subtitle', 'Standfirst', 'textarea', ['help' => 'One or two sentences under the headline.']),
        $f('section', 'Section', 'text', ['help' => 'For example Culture, Tech, Opinion.']),
        $f('sponsored', 'Sponsored content', 'bool'),
    ], [$about('Describe your publication and its editorial team.'), $contact, ['title' => 'Write for us', 'slug' => 'write-for-us', 'content' => "## Write for us\n\nExplain how writers can pitch stories."]], ['journal', 'metro', 'default']],
    'news' => ['News site', 'megaphone', 'Fast-moving news with datelines, sources and breaking stories.', ['Article', 'Articles'], [
        $f('dateline', 'Dateline', 'text', ['help' => 'Where the story was reported, e.g. "Lagos".']),
        $f('source_url', 'Source link', 'url'),
        $f('breaking', 'Breaking news', 'bool'),
    ], [$about('Who runs this newsroom and your editorial standards.'), $contact, ['title' => 'Corrections', 'slug' => 'corrections', 'content' => "## Corrections policy\n\nHow readers can report errors and how you correct them."]], ['journal', 'metro']],
    'portfolio' => ['Portfolio', 'layers', 'Show off projects with clients, roles, links and image galleries.', ['Project', 'Projects'], [
        $f('client', 'Client'), $f('year', 'Year', 'number'), $f('role', 'My role'),
        $f('project_url', 'Live project link', 'url'), $f('gallery', 'Gallery', 'gallery'),
    ], [$about('Your story, skills and the kind of work you take on.'), $contact, ['title' => 'Services', 'slug' => 'services', 'content' => "## Services\n\n- Service one\n- Service two\n- Service three"]], ['default', 'lumen']],
    'photography' => ['Photography', 'camera', 'Photo stories and galleries with camera, lens and location details.', ['Photo story', 'Photo stories'], [
        $f('location', 'Location'), $f('camera', 'Camera'), $f('lens', 'Lens'), $f('gallery', 'Gallery', 'gallery'),
    ], [$about('Your photography style and the gear you love.'), $contact, ['title' => 'Prints & licensing', 'slug' => 'prints', 'content' => "## Prints & licensing\n\nHow to buy prints or license your photos."]], ['journal', 'default']],
    'recipes' => ['Recipes & food', 'utensils', 'A food blog with structured recipes: times, servings and ingredients.', ['Recipe', 'Recipes'], [
        $f('prep_time', 'Prep time (minutes)', 'number'), $f('cook_time', 'Cook time (minutes)', 'number'), $f('servings', 'Servings', 'number'),
        $f('difficulty', 'Difficulty', 'select', ['options' => ['Easy', 'Medium', 'Hard']]),
        $f('ingredients', 'Ingredients', 'list', ['help' => 'One ingredient per line, e.g. "2 cups flour".']),
        $f('calories', 'Calories per serving', 'number'),
    ], [$about('The story behind your kitchen.'), $contact], ['lumen', 'default']],
    'podcast' => ['Podcast', 'mic', 'Episodes with audio players, show notes, guests and transcripts.', ['Episode', 'Episodes'], [
        $f('audio', 'Episode audio', 'media', ['accept' => 'audio']), $f('episode', 'Episode number', 'number'), $f('season', 'Season', 'number'),
        $f('duration', 'Duration', 'text', ['help' => 'For example 42:10.']), $f('guests', 'Guests', 'list'), $f('transcript_url', 'Transcript link', 'url'),
    ], [$about('What the show is about and who hosts it.'), ['title' => 'Subscribe', 'slug' => 'subscribe-podcast', 'content' => "## Listen everywhere\n\nAdd links to Apple Podcasts, Spotify and your RSS feed."], $contact], ['default', 'metro']],
    'docs' => ['Documentation', 'book', 'Docs or a knowledge base: guides grouped by section with a reading order.', ['Guide', 'Guides'], [
        $f('section', 'Section', 'text', ['help' => 'Groups guides, e.g. Getting started.']), $f('order', 'Order in section', 'number'),
        $f('applies_to', 'Applies to version'), $f('related', 'Related links', 'list', ['help' => 'One URL per line.']),
    ], [['title' => 'Getting started', 'slug' => 'getting-started', 'content' => "## Getting started\n\nThe first page new users should read."], $contact], ['default']],
    'changelog' => ['Changelog', 'history', 'Product release notes with versions, release types and highlights.', ['Release', 'Releases'], [
        $f('version', 'Version', 'text', ['required' => true]), $f('release_type', 'Release type', 'select', ['options' => ['Major', 'Minor', 'Patch', 'Security']]),
        $f('highlights', 'Highlights', 'list'), $f('download_url', 'Download link', 'url'),
    ], [$about('The product these release notes cover.')], ['default', 'journal']],
    'events' => ['Events', 'calendar', 'Announce events with dates, venues, prices and ticket links.', ['Event', 'Events'], [
        $f('starts_at', 'Starts', 'datetime', ['required' => true]), $f('ends_at', 'Ends', 'datetime'),
        $f('venue', 'Venue'), $f('address', 'Address', 'textarea'), $f('price', 'Price', 'text', ['help' => 'For example "Free" or "$20".']),
        $f('ticket_url', 'Tickets link', 'url'), $f('online', 'Online event', 'bool'),
    ], [$about('Who organises these events.'), $contact], ['metro', 'default']],
    'business' => ['Business', 'building', 'A company website with news, case studies and service pages.', ['Update', 'Updates'], [
        $f('industry', 'Industry'), $f('client', 'Client'), $f('result', 'Key result', 'text', ['help' => 'For example "40% faster checkout".']),
    ], [$about('Your company, mission and team.'), ['title' => 'Services', 'slug' => 'services', 'content' => "## What we do\n\nDescribe your main services."], ['title' => 'Pricing', 'slug' => 'pricing', 'content' => "## Pricing\n\nOutline your plans or how to get a quote."], $contact], ['default', 'journal']],
    'restaurant' => ['Restaurant & café', 'coffee', 'Menu items, specials and news for a restaurant, café or bar.', ['Menu item', 'Menu'], [
        $f('price', 'Price'), $f('course', 'Course', 'select', ['options' => ['Starter', 'Main', 'Dessert', 'Drink', 'Special']]),
        $f('dietary', 'Dietary', 'list', ['help' => 'For example vegan, gluten-free.']), $f('available', 'Available now', 'bool', ['default' => true]),
    ], [$about('Your story, chef and opening hours.'), ['title' => 'Reservations', 'slug' => 'reservations', 'content' => "## Book a table\n\nPhone number, booking link and opening hours."], $contact], ['lumen', 'default']],
    'courses' => ['Courses', 'graduation', 'Lessons and courses with levels, durations, videos and resources.', ['Lesson', 'Lessons'], [
        $f('course', 'Course'), $f('lesson', 'Lesson number', 'number'), $f('level', 'Level', 'select', ['options' => ['Beginner', 'Intermediate', 'Advanced']]),
        $f('duration', 'Duration (minutes)', 'number'), $f('video', 'Lesson video', 'media', ['accept' => 'video']), $f('resources', 'Resources', 'list', ['help' => 'One link per line.']),
    ], [$about('Who teaches and what students will learn.'), $contact], ['default', 'metro']],
    'real-estate' => ['Real estate', 'home', 'Property listings with prices, rooms, size, status and photo galleries.', ['Listing', 'Listings'], [
        $f('price', 'Price', 'text', ['required' => true]), $f('listing_status', 'Status', 'select', ['options' => ['For sale', 'For rent', 'Under offer', 'Sold']]),
        $f('bedrooms', 'Bedrooms', 'number'), $f('bathrooms', 'Bathrooms', 'number'), $f('area', 'Floor area', 'text', ['help' => 'For example 120 m².']),
        $f('address', 'Address', 'textarea'), $f('gallery', 'Photos', 'gallery'),
    ], [$about('Your agency and the areas you cover.'), $contact], ['metro', 'default']],
    'jobs' => ['Job board', 'briefcase', 'Job listings with company, location, salary and an apply link.', ['Job', 'Jobs'], [
        $f('company', 'Company', 'text', ['required' => true]), $f('location', 'Location'), $f('remote', 'Remote friendly', 'bool'),
        $f('employment_type', 'Type', 'select', ['options' => ['Full-time', 'Part-time', 'Contract', 'Internship']]),
        $f('salary', 'Salary range'), $f('apply_url', 'Apply link', 'url', ['required' => true]), $f('closes_on', 'Applications close', 'date'),
    ], [$about('Who runs this job board.'), ['title' => 'Post a job', 'slug' => 'post-a-job', 'content' => "## Post a job\n\nExplain how employers can list a role."], $contact], ['journal', 'default']],
    'reviews' => ['Reviews', 'star', 'Product or service reviews with ratings, pros, cons and buy links.', ['Review', 'Reviews'], [
        $f('product', 'Product'), $f('rating', 'Rating (1–5)', 'number', ['min' => 1, 'max' => 5]), $f('price', 'Price'),
        $f('pros', 'Pros', 'list'), $f('cons', 'Cons', 'list'), $f('buy_url', 'Where to buy', 'url'),
    ], [$about('How you test and rate products.'), ['title' => 'Disclosure', 'slug' => 'disclosure', 'content' => "## Affiliate disclosure\n\nExplain any affiliate links or sponsorships."], $contact], ['default', 'metro']],
    'travel' => ['Travel', 'plane', 'Travel stories and guides with destinations, seasons and budgets.', ['Trip', 'Trips'], [
        $f('destination', 'Destination'), $f('country', 'Country'), $f('best_season', 'Best time to visit'),
        $f('budget', 'Budget', 'select', ['options' => ['Budget', 'Mid-range', 'Luxury']]), $f('map_url', 'Map link', 'url'), $f('gallery', 'Photos', 'gallery'),
    ], [$about('Where you have been and why you travel.'), $contact], ['lumen', 'journal']],
    'nonprofit' => ['Non-profit & community', 'heart', 'Campaigns, community news and calls to action with donation links.', ['Update', 'Updates'], [
        $f('campaign_goal', 'Campaign goal'), $f('raised', 'Raised so far'), $f('donate_url', 'Donate link', 'url'), $f('volunteer_url', 'Volunteer link', 'url'),
    ], [$about('Your mission, history and team.'), ['title' => 'Get involved', 'slug' => 'get-involved', 'content' => "## Get involved\n\nWays to donate, volunteer or spread the word."], $contact], ['default', 'lumen']],
    'newsletter' => ['Newsletter archive', 'mail', 'Publish every issue of your newsletter on the web and grow subscribers.', ['Issue', 'Issues'], [
        $f('issue', 'Issue number', 'number'), $f('sent_on', 'Sent on', 'date'),
    ], [$about('What the newsletter covers and how often it goes out.')], ['default', 'journal']],
];

$dir = $argv[1];
@mkdir($dir, 0775, true);
foreach ($types as $slug => [$name, $icon, $description, $labels, $fields, $pages, $themes]) {
    $data = [
        'slug' => $slug,
        'name' => $name,
        'icon' => $icon,
        'description' => $description,
        'labels' => ['post' => $labels[0], 'posts' => $labels[1]],
        'fields' => $fields,
        'pages' => $pages,
        'recommended_themes' => $themes,
    ];
    file_put_contents("$dir/$slug.json", json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n");
}
echo count($types) . " site types written\n";
