Pod::Spec.new do |s|
  s.name           = 'BdPlatform'
  s.version        = '1.0.0'
  s.summary        = 'BD Tracker platform helpers (streaming SHA-256, iCloud backup exclusion, native reload)'
  s.description    = 'Local Expo module providing streaming SHA-256 hashing, iCloud exclusion, and release reload.'
  s.author         = 'Sicca Labs'
  s.homepage       = 'https://siccalabs.local/bd-tracker'
  s.platforms      = { :ios => '18.0' }
  s.source         = { :git => '' }
  s.static_framework = true
  s.frameworks     = 'AVFoundation', 'Security'

  s.dependency 'ExpoModulesCore'

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
