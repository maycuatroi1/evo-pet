Pod::Spec.new do |s|
  s.name           = 'EvoPetLiveActivity'
  s.version        = '0.1.0'
  s.summary        = 'Live Activities of evo-pet step notes'
  s.author         = ''
  s.homepage       = 'https://github.com/maycuatroi1/evo-pet'
  s.license        = 'MIT'
  s.platforms      = { :ios => '16.2' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES', 'SWIFT_COMPILATION_MODE' => 'wholemodule' }
  s.source_files = '**/*.swift'
end
