Put your own font files here.

Names the site looks for (change them in src/fonts.css if yours are different):
  MyFont.woff2  (or MyFont.ttf)         normal weight
  (one file is enough; a separate bold file is optional, see src/fonts.css)

Best format is WOFF2 (small and fast). To convert a TTF or OTF to WOFF2 on a Mac, in Terminal:
  pip3 install fonttools brotli
  fonttools ttLib.woff2 compress MyFont.ttf
or use a free online converter.

Only use fonts you made yourself or whose licence allows use on a website.
