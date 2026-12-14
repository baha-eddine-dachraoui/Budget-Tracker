Pod::Spec.new do |s|
  s.name           = 'BdOcr'
  s.version        = '1.0.0'
  s.summary        = 'Offline bilingual French + Arabic receipt OCR for BD Tracker'
  s.description    = 'Apple Vision FR+AR receipt OCR returning normalized top-left bounding boxes.'
  s.author         = 'Sicca Labs'
  s.homepage       = 'https://siccalabs.local/bd-tracker'
  s.platforms      = { :ios => '18.0' }
  s.source         = { :git => '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
