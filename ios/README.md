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
