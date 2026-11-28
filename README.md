# Purple Cat

**A dot-and-drawing toy for small hands, on an Amazon Fire HD 8.** Thousands of colored dots form a cat, a heart, a star and more. Push them around with your fingers and they spring back. Draw something and it turns into dots too.

![Pushing the dot cat around, switching to the flower, drawing a smiley face and turning it into dots](docs/media/demo.gif)

Built with Vite, Preact, TypeScript and WebGL2, packaged with Capacitor and sideloaded. No network permission, no ads, no accounts.

## Run it

```sh
npm install
npm run dev            # desktop preview, mouse stands in for fingers
npm test               # sampler and morph tests
npm run apk            # debug APK (needs JDK 21 and the Android SDK, platform 36, build-tools 36.0.0)
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

## Credits

- Typeface: [Allo](https://allo.joshpuckett.me) by Josh Puckett, SIL Open Font License 1.1 (`src/design/fonts/Allo-OFL.txt`).
- Icons and shapes: [Phosphor Icons](https://phosphoricons.com), MIT.
