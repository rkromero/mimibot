export default function FabricaLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="texto-fabrica flex flex-col h-full">
      <div className="flex-1 overflow-auto">
        {children}
      </div>
    </div>
  )
}
