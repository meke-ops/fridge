IOS_PROJECT := ios/Fridge.xcodeproj
IOS_SCHEME := Fridge
IOS_DESTINATION ?= platform=iOS Simulator,name=iPhone 17 Pro,OS=latest
IOS_DERIVED_DATA ?= /tmp/fridge-deriveddata

.PHONY: generate-ios lint-ios build-ios test-ios verify-ios

generate-ios:
	xcodegen generate --spec ios/project.yml

lint-ios:
	swiftlint lint \
		--strict \
		--cache-path /tmp/fridge-swiftlint-cache \
		--config ios/.swiftlint.yml

build-ios: generate-ios
	xcodebuild \
		-project $(IOS_PROJECT) \
		-scheme $(IOS_SCHEME) \
		-destination 'generic/platform=iOS Simulator' \
		-derivedDataPath $(IOS_DERIVED_DATA) \
		CODE_SIGNING_ALLOWED=NO \
		build

test-ios: generate-ios
	xcodebuild \
		-project $(IOS_PROJECT) \
		-scheme $(IOS_SCHEME) \
		-destination '$(IOS_DESTINATION)' \
		-derivedDataPath $(IOS_DERIVED_DATA) \
		CODE_SIGNING_ALLOWED=NO \
		test

verify-ios: lint-ios test-ios
