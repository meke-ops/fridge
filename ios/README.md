# Fridge iOS

The native client targets iOS 18 and uses SwiftUI with strict Swift 6 concurrency.
iOS 26-only presentation APIs must be guarded with availability checks and have an
iOS 18 fallback.

## Project layout

- `Fridge/App`: application lifecycle and root composition
- `Fridge/DesignSystem`: shared visual tokens and styles
- `Fridge/Features`: one directory per user-facing screen or flow
- `Fridge/Platform`: wrappers around Apple frameworks and external SDKs
- `FridgeTests`: deterministic unit tests
- `FridgeUITests`: end-to-end application flows

`project.yml` is the source of truth for the generated Xcode project.

## Icons

`Fridge/Resources/Assets.xcassets/Icons` holds bold-weight SVGs from
[Phosphor Icons](https://phosphoricons.com) (MIT), vendored one file per icon
in use. The `PhosphorSwift` package was evaluated and rejected: it bundles every
icon in every weight and adds 85 MB to the app. To add an icon, copy
`<name>-bold.svg` from the Phosphor repository into a new imageset (template
rendering intent, vector representation preserved) and add a case to
`FridgeIcon`. The Apple logo on the sign-in button stays an SF Symbol, as
Apple's brand guidelines require.

## Commands

```sh
make generate-ios
make lint-ios
make build-ios
make test-ios
make verify-ios
```

Override `IOS_DESTINATION` when a different simulator is required:

```sh
make test-ios IOS_DESTINATION='platform=iOS Simulator,name=iPhone 17 Pro,OS=latest'
```

The current bundle identifier is a development value. Confirm it before creating the
App Store Connect record or provisioning profiles.
