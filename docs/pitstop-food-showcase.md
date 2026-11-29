# Pitstop welcome showcase

Company 2’s welcome card rotates five editable food references at ten-second intervals: three photos and two clips. Previous/Next and Pause/Start are available. Videos are muted and have playback controls; autoplay is skipped for reduced-motion preference, data saving, hidden tabs and an off-screen showcase. Only the selected video is loaded. Video playback depends on browser autoplay rules; visitors can use Play if autoplay is blocked.

The existing company gallery uses larger full-width, uncropped images and keeps its image-opening controls and captions. Its redundant heading and counters are hidden for company 2 only. The original company configuration/gallery records are retained.

## Management

Founder, Trust Admin with `companies:manage`, and explicitly authorised Pitstop managers use **Pitstop management → Store settings → What We Offer / Welcome food showcase**. They can edit the introduction and service blocks, add/remove/reorder showcase items, upload replacement photos and enter public MP4/WebM clip URLs. Save settings to publish. The existing version check prevents overwriting stale settings. Existing settings and custom images remain intact; defaults are added only for absent fields. No menu items, prices or room inventory are invented by this marketing copy. Live menu availability remains separately managed.

To add a local clip, upload the actual MP4/WebM to `assets` through the repository’s established media workflow, deploy it, then enter its `assets/...` path in management. External clip URLs must use HTTPS. Video uploading through the browser is not provided by the existing image-only upload endpoint; do not send video data to it. Photos use the current sanitised PostgreSQL image upload service.

## Reusable starter media

Downloaded 29 November 2026 under the [Pexels licence](https://www.pexels.com/license/). Reference material does not portray actual company food or staff. Existing dining/drink source credits remain in `pitstop-photo-sources.md`.

| Item | Source |
| --- | --- |
| Grilled meal photo | Existing `pitstop-dining.jpg` · [photo 2098110](https://www.pexels.com/photo/cooked-meat-2098110/) |
| Grill clip · `pitstop-grill.mp4` | Kuiyibo Campos · [A person is cooking food on a grill, 27641728](https://www.pexels.com/video/a-person-is-cooking-food-on-a-grill-27641728/) |
| Breakfast · `pitstop-breakfast.jpg` | Lubomir Vladikov · [A Stack of Pancakes With Fruits, 11881477](https://www.pexels.com/photo/a-stack-of-pancakes-with-fruits-11881477/) |
| Salad clip · `pitstop-salad.mp4` | Artem Podrez · [A Person Preparing a Salad, 7496058](https://www.pexels.com/video/a-person-preparing-a-salad-7496058/) |
| Drinks photo | Existing `pitstop-drinks.jpg` · [JÉSHOOTS, photo 3603](https://www.pexels.com/photo/breakfast-fresh-health-healthy-3603/) |

Videos are served from the existing public-assets boundary, extended only to MP4/WebM files, with HTTP range support from Express static serving. No server source, arbitrary repository paths or uploads directory are exposed.
