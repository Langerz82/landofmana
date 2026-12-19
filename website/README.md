# Website root

These files go in the web root of www.landofmana.com, next to the `play/` and `play-godot/` folders:

- `index.html`: the homepage (what search engines and link previews see first)
- `robots.txt` and `sitemap.xml`: tell search engines what to crawl
- `img/`: images used by the homepage

The homepage also uses `/play/img/common/og-image.jpg` and `/play/img/common/favicon.png`, which ship with the web client.

## After uploading

1. Redirect `landofmana.com` to `https://www.landofmana.com` with a permanent (301) redirect, so search engines only see one site.
2. Add the site to Google Search Console and Bing Webmaster Tools, and submit `https://www.landofmana.com/sitemap.xml`.
