Pod::Spec.new do |s|
  s.name = 'SaifenMotion'
  s.version = '1.0.0'
  s.summary = 'Process accelerometer windows locally with Core Motion'
  s.license = { :type => 'Proprietary' }
  s.author = 'SAIFEN'
  s.homepage = 'https://github.com/correadeoliveira/teste-saif'
  s.source = { :git => "#{s.homepage}.git" }
  s.platforms = { :ios => '16.4' }
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'CoreMotion'
  s.source_files = '*.swift'
end
