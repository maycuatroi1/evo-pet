const fs = require("node:fs");
const path = require("node:path");
const { withEntitlementsPlist, withInfoPlist, withProjectBuildGradle, withXcodeProject } = require("expo/config-plugins");

const WIDGET_TARGET = "EvoPetWidgets";
const SHARED_GROUP = "EvoPetShared";
const MOBILE = path.join(__dirname, "..");
const WIDGET_DIR = path.join(MOBILE, "targets/ios/widgets");
const SHARED_FILES = [
  path.join(MOBILE, "targets/ios/shared/AnswerNoteIntent.swift"),
  path.join(MOBILE, "modules/live-activity/ios/NoteActivityAttributes.swift"),
  path.join(MOBILE, "modules/live-activity/ios/EvoPetShared.swift"),
];
const APP_GROUP_KEY = "com.apple.security.application-groups";

function bundleIdOf(config) {
  const id = config.ios?.bundleIdentifier;
  if (!id) throw new Error("withEvoPetSurfaces needs ios.bundleIdentifier");
  return id;
}

function appGroupOf(config) {
  return `group.${bundleIdOf(config)}`;
}

function widgetBundleIdOf(config) {
  return `${bundleIdOf(config)}.widgets`;
}

function entitlementsXml(group) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>${APP_GROUP_KEY}</key>
  <array>
    <string>${group}</string>
  </array>
</dict>
</plist>
`;
}

function fileType(name) {
  if (name.endsWith(".swift")) return "sourcecode.swift";
  if (name.endsWith(".entitlements")) return "text.plist.entitlements";
  return "text.plist.xml";
}

function addFileRef(project, name) {
  const uuid = project.generateUuid();
  const section = project.pbxFileReferenceSection();
  section[uuid] = { isa: "PBXFileReference", lastKnownFileType: fileType(name), path: `"${name}"`, sourceTree: '"<group>"' };
  section[`${uuid}_comment`] = name;
  return { uuid, name };
}

function addGroup(project, name, files) {
  const uuid = project.generateUuid();
  const groups = project.hash.project.objects.PBXGroup;
  groups[uuid] = { isa: "PBXGroup", children: files.map((f) => ({ value: f.uuid, comment: f.name })), path: `"${name}"`, sourceTree: '"<group>"' };
  groups[`${uuid}_comment`] = name;
  const mainGroup = project.getFirstProject().firstProject.mainGroup;
  groups[mainGroup].children.push({ value: uuid, comment: name });
}

function sourcesPhaseOf(project, targetUuid) {
  const phases = project.hash.project.objects.PBXSourcesBuildPhase;
  const target = project.pbxNativeTargetSection()[targetUuid];
  const ref = target.buildPhases.find((p) => phases[p.value]);
  if (!ref) throw new Error(`target ${target.name} has no Sources phase`);
  return phases[ref.value];
}

function addSources(project, targetUuid, files) {
  const phase = sourcesPhaseOf(project, targetUuid);
  const section = project.pbxBuildFileSection();
  for (const file of files.filter((f) => f.name.endsWith(".swift"))) {
    const uuid = project.generateUuid();
    section[uuid] = { isa: "PBXBuildFile", fileRef: file.uuid, fileRef_comment: file.name };
    section[`${uuid}_comment`] = `${file.name} in Sources`;
    phase.files.push({ value: uuid, comment: `${file.name} in Sources` });
  }
}

function buildConfigurationsOf(project, target) {
  const lists = project.pbxXCConfigurationList();
  const configs = project.pbxXCBuildConfigurationSection();
  return lists[target.buildConfigurationList].buildConfigurations.map((c) => configs[c.value]);
}

function copyInto(dir, files) {
  fs.mkdirSync(dir, { recursive: true });
  for (const file of files) fs.copyFileSync(file, path.join(dir, path.basename(file)));
  return files.map((f) => path.basename(f));
}

function addWidgetTarget(project, config, iosRoot) {
  const group = appGroupOf(config);
  const widgetFiles = copyInto(
    path.join(iosRoot, WIDGET_TARGET),
    fs.readdirSync(WIDGET_DIR).map((f) => path.join(WIDGET_DIR, f)),
  );
  fs.writeFileSync(path.join(iosRoot, WIDGET_TARGET, `${WIDGET_TARGET}.entitlements`), entitlementsXml(group));
  const sharedFiles = copyInto(path.join(iosRoot, SHARED_GROUP), SHARED_FILES);

  if (project.pbxTargetByName(WIDGET_TARGET) || project.pbxTargetByName(`"${WIDGET_TARGET}"`)) return;

  const app = project.getFirstTarget();
  const appSettings = buildConfigurationsOf(project, app.firstTarget)[0].buildSettings;

  const shared = sharedFiles.map((name) => addFileRef(project, name));
  addGroup(project, SHARED_GROUP, shared);
  addSources(project, app.uuid, shared);

  const widget = [...widgetFiles, `${WIDGET_TARGET}.entitlements`].map((name) => addFileRef(project, name));
  addGroup(project, WIDGET_TARGET, widget);

  const objects = project.hash.project.objects;
  objects.PBXTargetDependency ??= {};
  objects.PBXContainerItemProxy ??= {};
  const target = project.addTarget(WIDGET_TARGET, "app_extension", WIDGET_TARGET, widgetBundleIdOf(config));
  const product = project.pbxFileReferenceSection()[target.pbxNativeTarget.productReference];
  for (const [k, v] of Object.entries(product)) if (v === undefined) delete product[k];
  project.addBuildPhase([], "PBXSourcesBuildPhase", "Sources", target.uuid);
  project.addBuildPhase([], "PBXFrameworksBuildPhase", "Frameworks", target.uuid);
  project.addBuildPhase([], "PBXResourcesBuildPhase", "Resources", target.uuid);
  addSources(project, target.uuid, [...widget, ...shared]);

  for (const c of buildConfigurationsOf(project, target.pbxNativeTarget)) {
    Object.assign(c.buildSettings, {
      APPLICATION_EXTENSION_API_ONLY: "YES",
      CLANG_ENABLE_MODULES: "YES",
      CODE_SIGN_ENTITLEMENTS: `"${WIDGET_TARGET}/${WIDGET_TARGET}.entitlements"`,
      CURRENT_PROJECT_VERSION: `"${config.ios?.buildNumber ?? "1"}"`,
      EVO_PET_APP_GROUP: `"${group}"`,
      GENERATE_INFOPLIST_FILE: "NO",
      INFOPLIST_FILE: `"${WIDGET_TARGET}/Info.plist"`,
      IPHONEOS_DEPLOYMENT_TARGET: appSettings.IPHONEOS_DEPLOYMENT_TARGET ?? "16.4",
      MARKETING_VERSION: `"${config.version ?? "1.0"}"`,
      PRODUCT_NAME: '"$(TARGET_NAME)"',
      SWIFT_VERSION: "5.0",
      TARGETED_DEVICE_FAMILY: '"1,2"',
    });
    if (appSettings.DEVELOPMENT_TEAM) c.buildSettings.DEVELOPMENT_TEAM = appSettings.DEVELOPMENT_TEAM;
  }
}

const withAppGroup = (config) => {
  const group = appGroupOf(config);
  config = withEntitlementsPlist(config, (c) => {
    const groups = new Set(c.modResults[APP_GROUP_KEY] ?? []);
    groups.add(group);
    c.modResults[APP_GROUP_KEY] = [...groups];
    return c;
  });
  return withInfoPlist(config, (c) => {
    c.modResults.EvoPetAppGroup = group;
    return c;
  });
};

const withWidgetTarget = (config) =>
  withXcodeProject(config, (c) => {
    addWidgetTarget(c.modResults, c, c.modRequest.platformProjectRoot);
    return c;
  });

function kotlinVersion(projectRoot) {
  const rn = path.dirname(require.resolve("react-native/package.json", { paths: [projectRoot] }));
  const toml = fs.readFileSync(path.join(rn, "gradle/libs.versions.toml"), "utf8");
  const m = /^kotlin\s*=\s*"([^"]+)"/m.exec(toml);
  if (!m) throw new Error("no kotlin version in react-native/gradle/libs.versions.toml");
  return m[1];
}

const withComposeCompiler = (config) =>
  withProjectBuildGradle(config, (c) => {
    const line = `    classpath("org.jetbrains.kotlin:compose-compiler-gradle-plugin:\${findProperty('android.kotlinVersion') ?: '${kotlinVersion(c.modRequest.projectRoot)}'}")`;
    if (c.modResults.contents.includes("compose-compiler-gradle-plugin")) return c;
    const anchor = /^.*classpath\(.*kotlin-gradle-plugin.*$/m;
    if (!anchor.test(c.modResults.contents)) throw new Error("android/build.gradle has no kotlin-gradle-plugin classpath");
    c.modResults.contents = c.modResults.contents.replace(anchor, (m) => `${m}\n${line}`);
    return c;
  });

module.exports = (config) => withComposeCompiler(withWidgetTarget(withAppGroup(config)));
module.exports.appGroupOf = appGroupOf;
module.exports.widgetBundleIdOf = widgetBundleIdOf;
module.exports.WIDGET_TARGET = WIDGET_TARGET;
