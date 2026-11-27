GALLERY MEDIA FOLDERS
=====================

This is the only place you need for the Gallery page. Drop files in and refresh
the Gallery - new items appear automatically. No code edits or rebuild needed
(the server reads these folders at runtime).

FOLDER LAYOUT
-------------
  gallery/
    videos/    <- video files + their thumbnails ONLY
    photos/    <- photo files ONLY
    gallery.json  <- optional titles, captions, tags, order, thumbnails
    README.txt    <- this file

Supported types:
  Photos : .jpg .jpeg .png .webp .gif .avif .svg   (put in photos/)
  Videos : .mp4 .webm .m4v .mov .ogv               (put in videos/)
  Thumbnails for videos: any supported image format (put in videos/)

A video's thumbnail is an image with the same base name in videos/:
  weekend-match.mp4  +  weekend-match.jpg
Images in videos/ are used only as thumbnails - they do NOT appear as photo cards.

NAMES / TITLES
--------------
The filename becomes the title: "weekend-match.mp4" -> "Weekend Match".
To customise titles, captions, category tags, ordering or thumbnails, edit
gallery.json (see the existing entries). Keys use the folder prefix:

  "videos/weekend-match.mp4": {
    "title": "Weekend Match",
    "caption": "Sunday evening five-a-side.",
    "categories": ["Videos", "Night Matches"],
    "thumbnail": "videos/weekend-match.jpg",
    "order": 13
  },
  "photos/new-photo.jpg": { "title": "New Photo", "order": 14 }

- categories: any names you want; filter buttons are built from them automatically.
- order: lower numbers show first. Files without an order go last, alphabetically.
- thumbnail: any image in videos/ (or a /path or https:// URL). Overrides the
  automatic same-name image. Images used only as thumbnails stay out of the grid.
- Files without a gallery.json entry still appear, with a name-based title.

CHANGING MEDIA
--------------
Replace a file with the SAME name to change what visitors see - links stay valid.
Rename or delete a file to remove it from the gallery.
To replace a video's thumbnail, overwrite its matching image in videos/, or set
"thumbnail" in gallery.json to another filename.

TIPS
----
MP4 (H.264), 1080p or smaller, ideally under 15 MB. Videos autoplay muted in the
showcase and have sound controls in the full-screen viewer.

If you deploy to a host with an ephemeral filesystem (e.g. Vercel serverless),
these folders must be included at deploy time; adding files later needs a redeploy.
