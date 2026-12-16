import React from 'react'
import './jet.css'

// Pre-rendered 3D views avoid creating a second graphics context next to the globe.
export function Jet() {
  return <span className="trips-jet" aria-hidden="true"/>
}
