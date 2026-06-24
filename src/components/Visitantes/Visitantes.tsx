import { useEffect, useState } from 'react'
import './Visitantes.css'
import type { ComponentProps } from '../../types'
import ApiService from '../../services/api'

type EstadoVisita = 'Activo' | 'Finalizado' | 'Sin ingreso'

type VisitanteRow = {
  id: number
  nombre: string
  visitaA: string
  entrada: string
  salida: string
  duracion: string
  estado: EstadoVisita
  registro: string
}

export default function Visitantes({}: ComponentProps) {
  const [searchTerm, setSearchTerm] = useState('')
  const [nombreCompleto, setNombreCompleto] = useState('')
  const [dni, setDni] = useState('')
  const [visitaA, setVisitaA] = useState('')
  const [feedback, setFeedback] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [actionLoadingId, setActionLoadingId] = useState<number | null>(null)

  const [visitantes, setVisitantes] = useState<VisitanteRow[]>([])

  // Combina fecha + hora en un Date (acepta HH:MM o HH:MM:SS).
  const toDate = (fecha?: unknown, hora?: unknown) => {
    const f = String(fecha || '').trim()
    const h = String(hora || '').trim()
    if (!f || !h) return null
    const dt = new Date(`${f}T${h.length === 5 ? `${h}:00` : h}`)
    return Number.isNaN(dt.getTime()) ? null : dt
  }

  const calcDuracion = (fecha: unknown, entrada: unknown, salida: unknown) => {
    const start = toDate(fecha, entrada)
    if (!start) return '-'
    const end = salida ? toDate(fecha, salida) : new Date()
    if (!end) return '-'
    let ms = end.getTime() - start.getTime()
    if (ms < 0) ms += 24 * 60 * 60 * 1000 // cruzó medianoche
    const horas = Math.floor(ms / (60 * 60 * 1000))
    const minutos = Math.floor((ms % (60 * 60 * 1000)) / (60 * 1000))
    return `${horas}h ${minutos}m`
  }

  const cargarVisitantes = async () => {
    setIsLoading(true)
    try {
      const [rows, departamentos, historial] = await Promise.all([
        ApiService.getVisitantes(),
        ApiService.getDepartamentos(),
        ApiService.getHistorial(),
      ])

      const depMap = new Map<number, string>()
      departamentos.forEach((dep) => {
        const id = Number(dep.iddepartamento)
        if (!Number.isNaN(id)) {
          depMap.set(id, String(dep.codigo || `ID ${id}`))
        }
      })

      // Sesión más reciente por visitante (el historial viene ordenado desc por fecha/hora).
      const sesionPorVisitante = new Map<number, Record<string, unknown>>()
      historial.forEach((h) => {
        const idv = Number(h.idvisitante)
        if (Number.isNaN(idv) || !h.idvisitante) return
        if (!sesionPorVisitante.has(idv)) {
          sesionPorVisitante.set(idv, h)
        }
      })

      const mapped: VisitanteRow[] = rows.map((v) => {
        const id = Number(v.idvisitante)
        const idDepartamento = Number(v.iddepartamento)
        const sesion = sesionPorVisitante.get(id)

        let estado: EstadoVisita = 'Sin ingreso'
        let entrada = '-'
        let salida = '—'
        let duracion = '-'

        if (sesion) {
          entrada = String(sesion.hora_entrada || '-').slice(0, 5)
          if (sesion.hora_salida) {
            estado = 'Finalizado'
            salida = String(sesion.hora_salida).slice(0, 5)
            duracion = calcDuracion(sesion.fecha_entrada, sesion.hora_entrada, sesion.hora_salida)
          } else {
            estado = 'Activo'
            duracion = calcDuracion(sesion.fecha_entrada, sesion.hora_entrada, null)
          }
        }

        const fechaVisita = String(v.fecha_visita || '')
        return {
          id,
          nombre: `${String(v.nombre || '')} ${String(v.apellido || '')}`.trim(),
          visitaA: depMap.get(idDepartamento) || `ID ${idDepartamento}`,
          entrada,
          salida,
          duracion,
          estado,
          registro: fechaVisita ? new Date(`${fechaVisita}T00:00:00`).toLocaleDateString('es-PE') : '-',
        }
      })

      setVisitantes(mapped)
      setFeedback(null)
    } catch {
      setVisitantes([])
      setFeedback('No se pudieron cargar visitantes desde backend.')
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    void cargarVisitantes()
  }, [])

  const hoyStr = new Date().toLocaleDateString('es-PE')
  const estadisticas = {
    visitantesActivos: visitantes.filter((v) => v.estado === 'Activo').length,
    finalizadosHoy: visitantes.filter((v) => v.estado === 'Finalizado' && v.registro === hoyStr).length,
    totalHoy: visitantes.length,
  }

  const filteredVisitantes = visitantes.filter(visitante =>
    visitante.nombre.toLowerCase().includes(searchTerm.toLowerCase()) ||
    visitante.visitaA.toLowerCase().includes(searchTerm.toLowerCase())
  )

  const estadoClass = (estado: EstadoVisita) => {
    if (estado === 'Activo') return 'activo'
    if (estado === 'Finalizado') return 'finalizado'
    return 'sin-ingreso'
  }

  const handleAutorizarIngreso = () => {
    const nombreCompletoLimpio = nombreCompleto.trim()
    const dniLimpio = dni.trim()
    const visitaALimpio = visitaA.trim().toUpperCase()

    if (!nombreCompletoLimpio || !dniLimpio || !visitaALimpio) {
      setFeedback('Por favor complete todos los campos requeridos.')
      return
    }

    if (!/^\d{8}$/.test(dniLimpio)) {
      setFeedback('El DNI debe contener exactamente 8 digitos.')
      return
    }

    const registrar = async () => {
      setIsSubmitting(true)
      try {
        const now = new Date()
        const nombreParts = nombreCompletoLimpio.split(/\s+/)
        const nombre = nombreParts.shift() || ''
        const apellido = nombreParts.join(' ') || '-'

        await ApiService.createVisitante({
          nombre,
          apellido,
          dni: dniLimpio,
          motivo: 'Registro rápido desde dashboard',
          fecha_visita: now.toISOString().slice(0, 10),
          hora_visita: now.toTimeString().slice(0, 8),
          depart_visita: visitaALimpio,
          acepta_foto: false,
          acepta_terminos: true,
        })

        setFeedback('Ingreso autorizado y guardado en backend.')
        setNombreCompleto('')
        setDni('')
        setVisitaA('')
        await cargarVisitantes()
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Error desconocido al registrar visitante.'
        setFeedback(`No se pudo registrar: ${message}`)
      } finally {
        setIsSubmitting(false)
      }
    }

    void registrar()
  }

  const handleFinalizar = async (id: number) => {
    setActionLoadingId(id)
    try {
      await ApiService.finalizarVisitante(id)
      setFeedback(`Visita finalizada. Hora de salida registrada.`)
      await cargarVisitantes()
      // notify other components (e.g. Historial) to refresh
      try {
        window.dispatchEvent(new CustomEvent('visitanteFinalizado', { detail: { id } }))
      } catch {
        // ignore if CustomEvent is not supported in some environments
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Error desconocido al finalizar visita.'
      setFeedback(`No se pudo finalizar visita: ${message}`)
    } finally {
      setActionLoadingId(null)
    }
  }

  return (
    <div className="visitantes-container">
      {/* Header */}
      <div className="visitantes-header">
        <div className="header-content">
          <h1>Gestión de Visitantes</h1>
          <p>Registra y controla el acceso de visitantes al condominio</p>
        </div>
      </div>

      {/* Registro Rápido */}
      <div className="registro-rapido">
        <div className="registro-header">
          <div className="registro-icon">✅</div>
          <div>
            <h3>Registro Rápido de Visitante</h3>
            <p>Completa los datos básicos para autorizar el ingreso</p>
          </div>
        </div>

        <div className="registro-form">
          <div className="form-row">
            <div className="form-group">
              <label>Nombre completo</label>
              <input
                type="text"
                placeholder="Ej: Juan Diego Pérez López"
                value={nombreCompleto}
                onChange={(e) => setNombreCompleto(e.target.value)}
                className="form-input"
              />
            </div>

            <div className="form-group">
              <label>DNI</label>
              <input
                type="text"
                placeholder="12345678"
                value={dni}
                onChange={(e) => setDni(e.target.value)}
                className="form-input"
              />
            </div>

            <div className="form-group">
              <label>Visita a</label>
              <input
                type="text"
                placeholder="Código de departamento (ej. A-101)"
                value={visitaA}
                onChange={(e) => setVisitaA(e.target.value)}
                className="form-input"
              />
            </div>

            <button onClick={handleAutorizarIngreso} className="autorizar-btn" disabled={isSubmitting}>
              {isSubmitting ? 'Autorizando...' : 'Autorizar Ingreso'}
            </button>
          </div>
        </div>
      </div>

      {/* Estadísticas */}
      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-number">{estadisticas.visitantesActivos}</div>
          <div className="stat-label">Visitantes Activos</div>
        </div>

        <div className="stat-card">
          <div className="stat-number">{estadisticas.finalizadosHoy}</div>
          <div className="stat-label">Finalizados Hoy</div>
        </div>

        <div className="stat-card">
          <div className="stat-number">{estadisticas.totalHoy}</div>
          <div className="stat-label">Total</div>
        </div>
      </div>

      {/* Búsqueda */}
      <div className="search-section">
        <div className="search-input-wrapper">
          <span className="search-icon">🔍</span>
          <input
            type="text"
            placeholder="Buscar por nombre o departamento..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="search-input"
          />
        </div>
      </div>

      {feedback && (
        <div className="no-results" style={{ marginBottom: '1rem' }}>
          <p>{feedback}</p>
        </div>
      )}

      {/* Tabla de Visitantes */}
      <div className="visitantes-table-container">
        <div className="table-header">
          <h3>Visitantes</h3>
        </div>

        <table className="visitantes-table">
          <thead>
            <tr>
              <th>VISITANTE</th>
              <th>VISITA A</th>
              <th>ENTRADA</th>
              <th>SALIDA</th>
              <th>DURACIÓN</th>
              <th>ESTADO</th>
              <th>REGISTRO</th>
              <th>ACCIONES</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={8}>Cargando visitantes...</td>
              </tr>
            )}
            {filteredVisitantes.map((visitante) => (
              <tr key={visitante.id}>
                <td className="visitante-name">{visitante.nombre}</td>
                <td className="visita-a">{visitante.visitaA}</td>
                <td>{visitante.entrada}</td>
                <td>{visitante.salida}</td>
                <td>{visitante.duracion}</td>
                <td>
                  <span className={`status-badge ${estadoClass(visitante.estado)}`}>
                    {visitante.estado}
                  </span>
                </td>
                <td>{visitante.registro}</td>
                <td>
                  <div className="actions-container">
                    {visitante.estado !== 'Finalizado' ? (
                      <button
                        onClick={() => void handleFinalizar(visitante.id)}
                        className="action-btn finalize-btn"
                        disabled={actionLoadingId === visitante.id}
                      >
                        {actionLoadingId === visitante.id ? 'Procesando...' : 'Finalizar'}
                      </button>
                    ) : (
                      <span className="accion-vacia">—</span>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {filteredVisitantes.length === 0 && !isLoading && (
        <div className="no-results">
          <p>No se encontraron visitantes que coincidan con la búsqueda.</p>
        </div>
      )}
    </div>
  )
}
