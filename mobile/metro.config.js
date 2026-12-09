const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "..");
const config = getDefaultConfig(projectRoot);

// Pip lives outside the app; these must resolve to the app's single copy or React and Reanimated break at runtime.
const SINGLETONS = ["react", "react-native", "react-native-reanimated", "react-native-worklets", "react-native-svg"];

config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, "node_modules"), path.resolve(workspaceRoot, "node_modules")];
const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const root = SINGLETONS.find((name) => moduleName === name || moduleName.startsWith(`${name}/`));
  const ctx = root ? { ...context, originModulePath: path.join(projectRoot, "package.json") } : context;
  return (upstream ?? context.resolveRequest)(ctx, moduleName, platform);
};

module.exports = config;
